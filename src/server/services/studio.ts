import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { requeue } from "../jobs/queue";
import sharp, { type OutputInfo } from "sharp";
import { z } from "zod";
import { keys, storage } from "@/integrations/storage";
import { FONT_PAIRINGS, THEME_IDS } from "@/shared/themes";
import { contrastRatio } from "@/shared/color";
import { audit } from "../audit";
import { db, t } from "../db";
import { DOWNLOAD_POLICIES } from "../db/schema";
import { AppError, invalid } from "../errors";
import { uuidv7 } from "../ids";
import { sniffImageFormat } from "../media/sniff";
import { requireAdmin, requireOwner, type Actor } from "../policy";
import { assertNotDemo, getSettings, stripeConfigured } from "../settings";
import { parse } from "../validation";

const optionalUrl = z
  .union([z.url("Enter a full web address, starting with https://"), z.literal("")])
  .optional()
  .transform((v) => v || null);

export const brandingInput = z.object({
  studioName: z.string().trim().min(1, "Enter your studio name.").max(120),
  contactEmail: z
    .union([z.email("Enter a valid email address."), z.literal("")])
    .optional()
    .transform((v) => v || null),
  websiteUrl: optionalUrl,
  websiteLinkLabel: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((v) => v || null),
  defaultTheme: z.enum(THEME_IDS),
  accent: z
    .union([z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a color like #2F4F3A."), z.literal("")])
    .optional(),
  fontPairing: z.enum(Object.keys(FONT_PAIRINGS) as [keyof typeof FONT_PAIRINGS]).optional(),
  showCredit: z.boolean().default(false),
  defaultDownloadPolicy: z.enum(DOWNLOAD_POLICIES),
});

export async function updateBranding(actor: Actor, raw: z.input<typeof brandingInput>) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(brandingInput, raw);
  if (input.accent) {
    const ratio = contrastRatio(input.accent, "#ffffff");
    if (ratio < 4.5) {
      throw invalid(
        `That color is too light for white button text (contrast ${ratio.toFixed(1)}:1, needs 4.5:1). Try a darker shade.`,
        { accent: "Too light" },
      );
    }
  }
  await getSettings();
  await db()
    .update(t.settings)
    .set({
      studioName: input.studioName,
      contactEmail: input.contactEmail,
      websiteUrl: input.websiteUrl,
      websiteLinkLabel: input.websiteLinkLabel,
      defaultTheme: input.defaultTheme,
      brandTokens: { accent: input.accent || undefined, fontPairing: input.fontPairing },
      showCredit: input.showCredit,
      defaultDownloadPolicy: input.defaultDownloadPolicy,
      updatedAt: new Date(),
    })
    .where(eq(t.settings.id, 1));
  await audit(actor, "settings.branding_updated");
}

export const modulesInput = z.object({
  commerce: z.boolean(),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/)
    .default("usd"),
});

export const watermarkInput = z.object({
  text: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((v) => v || null),
  useLogo: z.boolean().default(false),
  position: z.enum(["tiled", "center", "corner"]),
  opacity: z.coerce.number().min(0.1).max(0.8),
});

/** Changing the style re-renders watermarked previews in every gallery that uses them. */
export async function updateWatermark(actor: Actor, raw: z.input<typeof watermarkInput>) {
  requireAdmin(actor);
  assertNotDemo();
  const input = parse(watermarkInput, raw);
  const s = await getSettings();
  if (input.useLogo && !s.logoAssetId)
    throw invalid("Upload a logo first, or use text.", { useLogo: "No logo yet" });
  await db()
    .update(t.settings)
    .set({ watermark: input, updatedAt: new Date() })
    .where(eq(t.settings.id, 1));
  const marked = await db()
    .select({ id: t.galleries.id })
    .from(t.galleries)
    .where(and(eq(t.galleries.watermark, true), isNull(t.galleries.deletedAt)));
  for (const g of marked)
    await requeue("gallery.watermark", { galleryId: g.id }, `gallery:${g.id}:watermark`);
  await audit(actor, "settings.watermark_updated", undefined, { galleries: marked.length });
}

/** Owner-only (ADR-0014). Disabling a module never deletes its data. */
export async function updateModules(actor: Actor, raw: z.input<typeof modulesInput>) {
  requireOwner(actor);
  assertNotDemo();
  const input = parse(modulesInput, raw);
  if (input.commerce && !stripeConfigured()) {
    throw new AppError(
      "validation",
      "Selling needs Stripe. Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET first (docs/INSTALL.md).",
    );
  }
  const s = await getSettings();
  await db()
    .update(t.settings)
    .set({
      modules: { ...s.modules, commerce: input.commerce },
      currency: input.currency,
      updatedAt: new Date(),
    })
    .where(eq(t.settings.id, 1));
  await audit(actor, "settings.modules_updated", undefined, { commerce: input.commerce });
}

/** Logo (≤ 800px PNG) or favicon (64px PNG). Re-encoded, so the stored file is always safe to serve. */
export async function uploadBrandAsset(actor: Actor, kind: "logo" | "favicon", file: Buffer) {
  requireAdmin(actor);
  assertNotDemo();
  if (file.length > 10 * 1024 * 1024) throw invalid("Use an image under 10 MB.");
  if (!sniffImageFormat(file)) throw invalid("Use a PNG, JPEG or WebP image.");
  let out: { data: Buffer; info: OutputInfo };
  try {
    const img = sharp(file, { limitInputPixels: 50_000_000 }).rotate();
    out = await (
      kind === "logo"
        ? img.resize(800, 400, { fit: "inside", withoutEnlargement: true })
        : img.resize(64, 64, { fit: "cover" })
    )
      .png()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw invalid("That image couldn't be read.");
  }
  const id = uuidv7();
  const key = keys.brand(id, "png");
  await storage().put(key, out.data, {
    contentType: "image/png",
    cacheControl: "public, max-age=31536000, immutable",
  });
  await db().insert(t.brandAssets).values({
    id,
    kind,
    storageKey: key,
    mimeType: "image/png",
    bytes: out.info.size,
    width: out.info.width,
    height: out.info.height,
  });
  await getSettings();
  await db()
    .update(t.settings)
    .set(kind === "logo" ? { logoAssetId: id } : { faviconAssetId: id })
    .where(eq(t.settings.id, 1));
  await audit(actor, `settings.${kind}_uploaded`);
  return id;
}

export async function removeBrandAsset(actor: Actor, kind: "logo" | "favicon") {
  requireAdmin(actor);
  assertNotDemo();
  await getSettings();
  await db()
    .update(t.settings)
    .set(kind === "logo" ? { logoAssetId: null } : { faviconAssetId: null })
    .where(eq(t.settings.id, 1));
}

/** Brand assets are public by design (they appear on every client page). */
export async function brandAsset(id: string) {
  const [a] = await db().select().from(t.brandAssets).where(eq(t.brandAssets.id, id));
  return a ?? null;
}

import "server-only";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { stripe, verifyWebhook, type Stripe } from "@/integrations/stripe";
import { audit } from "../audit";
import { hashToken, hmac, randomToken } from "../crypto";
import { db, t } from "../db";
import { env } from "../env";
import { AppError, notFound } from "../errors";
import { uuidv7 } from "../ids";
import { enqueue } from "../jobs/queue";
import { canViewGallery, canViewPhoto, requireAdmin, system, type Actor } from "../policy";
import { LIMITS, rateLimit } from "../rate-limit";
import { assertModuleEnabled, assertNotDemo, getSettings } from "../settings";
import { parse } from "../validation";
import { getGallery } from "./galleries";

/* Products (admin) ------------------------------------------------------------------------ */

export const productInput = z.object({
  name: z.string().trim().min(1, "Name the product.").max(120),
  kind: z.enum(["photo_download", "gallery_download"]),
  quality: z.enum(["web", "original"]),
  price: z.coerce.number().min(0.5, "The minimum price is 0.50.").max(100000),
  galleryId: z.uuid().nullable().optional(),
});

export async function listProducts(actor: Actor) {
  requireAdmin(actor);
  return db().select().from(t.products).orderBy(desc(t.products.active), t.products.priceMinor);
}

export async function createProduct(actor: Actor, raw: z.input<typeof productInput>) {
  requireAdmin(actor);
  assertNotDemo();
  await assertModuleEnabled("commerce");
  const input = parse(productInput, raw);
  const settings = await getSettings();
  const id = uuidv7();
  await db()
    .insert(t.products)
    .values({
      id,
      name: input.name,
      kind: input.kind,
      quality: input.quality,
      priceMinor: Math.round(input.price * 100),
      currency: settings.currency,
      galleryId: input.galleryId ?? null,
    });
  await audit(actor, "product.created", { kind: "product", id });
  return id;
}

export async function setProductActive(actor: Actor, productId: string, active: boolean) {
  requireAdmin(actor);
  assertNotDemo();
  await assertModuleEnabled("commerce");
  await db().update(t.products).set({ active }).where(eq(t.products.id, productId));
}

export async function listOrders(actor: Actor) {
  requireAdmin(actor);
  await assertModuleEnabled("commerce");
  return db()
    .select({
      order: t.orders,
      galleryTitle: t.galleries.title,
      items: sql<number>`(select count(*)::int from ${t.orderItems} i where i.order_id = ${t.orders}.${sql.identifier("id")})`,
    })
    .from(t.orders)
    .innerJoin(t.galleries, eq(t.galleries.id, t.orders.galleryId))
    .orderBy(desc(t.orders.createdAt))
    .limit(500);
}

/* Checkout -------------------------------------------------------------------------------- */

export const checkoutInput = z.object({
  galleryId: z.uuid(),
  items: z
    .array(z.object({ productId: z.uuid(), photoId: z.uuid().optional() }))
    .min(1)
    .max(500),
  email: z.union([z.email(), z.literal("")]).optional(),
});

const orderNumber = () =>
  `GK-${Date.now().toString(36).toUpperCase()}-${randomToken(3)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "X")}`;

/**
 * Creates a pending order and a Stripe Checkout Session. Prices, currency and what is being
 * bought come from the database; the client only names product and photo ids (ADR-0010).
 */
export async function createCheckout(
  actor: Actor,
  raw: z.input<typeof checkoutInput>,
  ip: string | null,
): Promise<{ url: string }> {
  await assertModuleEnabled("commerce");
  assertNotDemo();
  await rateLimit(`checkout:${ip ?? "unknown"}`, LIMITS.checkout);
  const input = parse(checkoutInput, raw);
  const gallery = await getGallery(input.galleryId).catch(() => null);
  if (!gallery || !canViewGallery(actor, gallery)) throw notFound("That gallery");
  const settings = await getSettings();

  const productIds = [...new Set(input.items.map((i) => i.productId))];
  const products = await db()
    .select()
    .from(t.products)
    .where(
      and(
        inArray(t.products.id, productIds),
        eq(t.products.active, true),
        or(isNull(t.products.galleryId), eq(t.products.galleryId, gallery.id)),
      ),
    );
  const productById = new Map(products.map((p) => [p.id, p]));

  const photoIds = [...new Set(input.items.map((i) => i.photoId).filter((x): x is string => !!x))];
  const photos = photoIds.length
    ? await db()
        .select()
        .from(t.photos)
        .where(and(inArray(t.photos.id, photoIds), eq(t.photos.galleryId, gallery.id)))
    : [];
  const restrictions = photos.some((p) => p.restricted)
    ? await db()
        .select()
        .from(t.photoRestrictions)
        .where(inArray(t.photoRestrictions.photoId, photoIds))
    : [];

  const lines: { product: (typeof products)[number]; photoId: string | null }[] = [];
  const seen = new Set<string>();
  for (const item of input.items) {
    const product = productById.get(item.productId);
    if (!product || product.currency !== settings.currency)
      throw new AppError("validation", "One of those items is no longer available.");
    if (product.kind === "photo_download") {
      const photo = photos.find((p) => p.id === item.photoId);
      const restrictedTo = restrictions
        .filter((r) => r.photoId === photo?.id)
        .map((r) => r.proofingSessionId);
      if (!photo || !canViewPhoto(actor, gallery, photo, restrictedTo))
        throw new AppError("validation", "One of those photos is no longer available.");
    }
    const key = `${product.id}:${product.kind === "photo_download" ? item.photoId : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ product, photoId: product.kind === "photo_download" ? item.photoId! : null });
  }

  const total = lines.reduce((s, l) => s + l.product.priceMinor, 0);
  const orderId = uuidv7();
  const accessToken = orderAccessToken(orderId);
  const number = orderNumber();
  await db().transaction(async (tx) => {
    await tx.insert(t.orders).values({
      id: orderId,
      number,
      galleryId: gallery.id,
      proofingSessionId:
        actor.kind === "visitor" && actor.grant.type === "proofing"
          ? actor.grant.proofingSessionId
          : null,
      customerEmail: input.email || null,
      totalMinor: total,
      currency: settings.currency,
      accessTokenHash: hashToken(accessToken),
    });
    await tx.insert(t.orderItems).values(
      lines.map((l) => ({
        id: uuidv7(),
        orderId,
        productId: l.product.id,
        photoId: l.photoId,
        unitPriceMinor: l.product.priceMinor,
        productSnapshot: {
          name: l.product.name,
          kind: l.product.kind,
          quality: l.product.quality,
        },
      })),
    );
  });

  const filenames = new Map(photos.map((p) => [p.id, p.originalFilename]));
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer_email: input.email || undefined,
    client_reference_id: orderId,
    metadata: { orderId, galleryId: gallery.id },
    line_items: lines.map((l) => ({
      quantity: 1,
      price_data: {
        currency: settings.currency,
        unit_amount: l.product.priceMinor,
        product_data: {
          name: l.photoId
            ? `${l.product.name} — ${filenames.get(l.photoId) ?? "photo"}`
            : `${l.product.name} — ${gallery.title}`,
        },
      },
    })),
    success_url: `${env().APP_URL}/o/${accessToken}`,
    cancel_url: `${env().APP_URL}/g/${gallery.slug}`,
  });
  await db()
    .update(t.orders)
    .set({ stripeCheckoutSessionId: session.id })
    .where(eq(t.orders.id, orderId));
  if (!session.url)
    throw new AppError("integration", "Stripe didn't return a checkout page. Try again.");
  return { url: session.url };
}

/* Webhook --------------------------------------------------------------------------------- */

/**
 * Verifies the raw body signature, then processes each event exactly once (stripe_events
 * primary key). Fulfillment happens only here — never on the success redirect.
 */
export async function handleStripeWebhook(
  rawBody: string,
  signature: string | null,
): Promise<"processed" | "duplicate" | "ignored"> {
  let event: Stripe.Event;
  try {
    event = verifyWebhook(rawBody, signature);
  } catch {
    throw new AppError("validation", "Invalid webhook signature");
  }
  const inserted = await db()
    .insert(t.stripeEvents)
    .values({ eventId: event.id, type: event.type })
    .onConflictDoNothing()
    .returning({ id: t.stripeEvents.eventId });
  if (!inserted.length) {
    const [existing] = await db()
      .select()
      .from(t.stripeEvents)
      .where(eq(t.stripeEvents.eventId, event.id));
    if (existing?.processedAt) return "duplicate";
  }
  let result: "processed" | "ignored" = "ignored";
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object;
      if (s.payment_status === "paid") {
        await fulfillOrder(
          s.id,
          typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
          s.customer_details?.email ?? null,
        );
        result = "processed";
      }
      break;
    }
    case "checkout.session.expired": {
      await db()
        .update(t.orders)
        .set({ status: "expired" })
        .where(
          and(
            eq(t.orders.stripeCheckoutSessionId, event.data.object.id),
            eq(t.orders.status, "pending"),
          ),
        );
      result = "processed";
      break;
    }
    case "charge.refunded": {
      const pi = event.data.object.payment_intent;
      const piId = typeof pi === "string" ? pi : pi?.id;
      if (piId && event.data.object.refunded) {
        await db().transaction(async (tx) => {
          const [order] = await tx
            .update(t.orders)
            .set({ status: "refunded" })
            .where(eq(t.orders.stripePaymentIntentId, piId))
            .returning({ id: t.orders.id });
          if (order)
            await tx
              .update(t.downloadGrants)
              .set({ revokedAt: new Date() })
              .where(eq(t.downloadGrants.orderId, order.id));
        });
        result = "processed";
      }
      break;
    }
  }
  await db()
    .update(t.stripeEvents)
    .set({ processedAt: new Date() })
    .where(eq(t.stripeEvents.eventId, event.id));
  return result;
}

type Fulfilled = {
  orderId: string;
  number: string;
  buyer: string | null;
  total: string;
  galleryId: string;
  items: string[];
};

/** Marks an order paid and issues its download grant in one transaction. Idempotent. */
export async function fulfillOrder(
  checkoutSessionId: string,
  paymentIntentId: string | null,
  email: string | null,
) {
  let done: Fulfilled | null = null;
  await db().transaction(async (tx) => {
    await tx.execute(
      sql`select id from ${t.orders} where stripe_checkout_session_id = ${checkoutSessionId} for update`,
    );
    const [order] = await tx
      .select()
      .from(t.orders)
      .where(eq(t.orders.stripeCheckoutSessionId, checkoutSessionId));
    if (!order || order.status === "fulfilled" || order.status === "refunded") return;
    const items = await tx.select().from(t.orderItems).where(eq(t.orderItems.orderId, order.id));
    const wholeGallery = items.some((i) => i.productSnapshot.kind === "gallery_download");
    const quality = items.some((i) => i.productSnapshot.quality === "original")
      ? "original"
      : "web";
    await tx
      .insert(t.downloadGrants)
      .values({
        id: uuidv7(),
        // The order's access token doubles as the receipt's download credential.
        tokenHash: order.accessTokenHash,
        orderId: order.id,
        galleryId: order.galleryId,
        photoIds: wholeGallery ? null : items.map((i) => i.photoId).filter((x): x is string => !!x),
        quality,
      })
      .onConflictDoNothing();
    await tx
      .update(t.orders)
      .set({
        status: "fulfilled",
        paidAt: order.paidAt ?? new Date(),
        fulfilledAt: new Date(),
        stripePaymentIntentId: paymentIntentId,
        customerEmail: order.customerEmail ?? email,
      })
      .where(eq(t.orders.id, order.id));
    done = {
      orderId: order.id,
      number: order.number,
      buyer: order.customerEmail ?? email,
      total: formatMoney(order.totalMinor, order.currency),
      galleryId: order.galleryId,
      items: items.map((i) => i.productSnapshot.name),
    };
  });
  // Assigned inside the transaction callback, which TypeScript can't follow.
  const d = done as Fulfilled | null;
  if (!d) return;
  await audit(system, "order.fulfilled", { kind: "order", id: d.orderId });
  if (d.buyer) {
    await enqueue(
      "email.send",
      {
        template: "order_receipt",
        to: d.buyer,
        data: { number: d.number, url: `${env().APP_URL}/o/${orderAccessToken(d.orderId)}` },
      },
      { idempotencyKey: `receipt:${d.orderId}` },
    );
  }
  // Tell the photographer they made a sale.
  const settings = await getSettings();
  if (settings.contactEmail) {
    const gallery = await getGallery(d.galleryId).catch(() => null);
    await enqueue(
      "email.send",
      {
        template: "sale_made",
        to: settings.contactEmail,
        data: {
          number: d.number,
          total: d.total,
          buyer: d.buyer ?? "A client",
          items: d.items.join(", "),
          galleryTitle: gallery?.title ?? "your gallery",
          url: `${env().APP_URL}/admin/orders`,
        },
      },
      { idempotencyKey: `sale-notice:${d.orderId}` },
    );
  }
}

export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(minor / 100);
}

/**
 * The receipt link token is derived from the order id with SESSION_SECRET, so fulfillment can
 * email it without storing it. Only its hash is stored for lookup.
 */
export function orderAccessToken(orderId: string): string {
  return hmac(env().SESSION_SECRET, `order-access:${orderId}`);
}

/* Receipt page ---------------------------------------------------------------------------- */

export async function orderByAccessToken(token: string) {
  if (!token || token.length > 100) return null;
  const [order] = await db()
    .select()
    .from(t.orders)
    .where(eq(t.orders.accessTokenHash, hashToken(token)));
  if (!order) return null;
  const [items, gallery, grant] = await Promise.all([
    db().select().from(t.orderItems).where(eq(t.orderItems.orderId, order.id)),
    getGallery(order.galleryId).catch(() => null),
    db()
      .select()
      .from(t.downloadGrants)
      .where(and(eq(t.downloadGrants.orderId, order.id), isNull(t.downloadGrants.revokedAt)))
      .then((r) => r[0] ?? null),
  ]);
  return { order, items, gallery, grant };
}

/**
 * Seeds a safe demo: a studio, two galleries of generated (license-free) sample images, a share
 * link and a client who has picked favorites. Run against an empty database:
 *
 *   pnpm db:migrate && pnpm db:seed-demo
 *
 * Then start the app with DEMO_MODE=true to make the admin read-only (docs/DEMO.md).
 *
 * To use real photographs instead (for screenshots), set DEMO_PHOTOS_DIR to a folder holding
 * wedding/ (18 JPEGs) and lake/ (9 JPEGs); files are used in name order. You must have the right
 * to use them; nothing from that folder is committed.
 */
process.env.DEMO_MODE = "false"; // seeding writes; the running demo is read-only

import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { keys, storage } from "../src/integrations/storage";
import { closeDb, db, t } from "../src/server/db";
import { env } from "../src/server/env";
import { runForBudget } from "../src/server/jobs/runner";
import type { Actor } from "../src/server/policy";
import { DEMO_LOGIN } from "../src/shared/demo";
import { adminFromSessionToken, ownerExists, setupOwner } from "../src/server/services/auth";
import {
  createGallery,
  createSection,
  movePhotosToSection,
  updateGallery,
} from "../src/server/services/galleries";
import {
  createProofingSession,
  createShareLink,
  enterWithToken,
  visitorFromToken,
} from "../src/server/services/sharing";
import { updateBranding } from "../src/server/services/studio";
import { addComment, setFavorite } from "../src/server/services/viewing";
import { generateKeyBetween } from "fractional-indexing";
import { uuidv7 } from "../src/server/ids";
import { enqueue } from "../src/server/jobs/queue";

const { email: DEMO_EMAIL, password: DEMO_PASSWORD } = DEMO_LOGIN;

const PALETTES = [
  ["#1f2a36", "#c9a27e", "#e8d8c3"],
  ["#2d2420", "#b5654a", "#f0c9a0"],
  ["#14232b", "#5f8ea0", "#d9e6ea"],
  ["#262626", "#8c8c8c", "#efefef"],
  ["#1d2b1f", "#6f8f5c", "#e3e8c8"],
  ["#2b1d2a", "#9a5f7f", "#f1d3e0"],
];

/** Abstract, photographic-feeling compositions generated locally: no third-party image rights. */
async function sampleImage(seed: number, portrait: boolean): Promise<Buffer> {
  const w = portrait ? 2000 : 3000;
  const h = portrait ? 3000 : 2000;
  const [dark, mid, light] = PALETTES[seed % PALETTES.length]!;
  const rand = (n: number) => ((Math.sin(seed * 9301 + n * 49297) + 1) / 2) % 1;
  const blobs = Array.from(
    { length: 7 },
    (_, i) =>
      `<circle cx="${Math.round(rand(i) * w)}" cy="${Math.round(rand(i + 20) * h)}" r="${Math.round(200 + rand(i + 40) * 700)}" fill="${i % 2 ? light : mid}" opacity="${(0.15 + rand(i + 60) * 0.35).toFixed(2)}"/>`,
  ).join("");
  const horizon = Math.round(h * (0.45 + rand(99) * 0.25));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${mid}"/></linearGradient>
      <linearGradient id="ground" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
      <filter id="soft"><feGaussianBlur stdDeviation="60"/></filter>
    </defs>
    <rect width="100%" height="100%" fill="url(#sky)"/>
    <g filter="url(#soft)">${blobs}</g>
    <path d="M0 ${horizon} Q ${w * 0.3} ${horizon - h * 0.08} ${w * 0.55} ${horizon} T ${w} ${horizon - h * 0.04} V ${h} H 0 Z" fill="url(#ground)"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).withMetadata({}).toBuffer();
}

/** JPEGs from DEMO_PHOTOS_DIR/<sub>, in name order, or null to use generated images. */
async function photoSet(sub: string, count: number): Promise<Buffer[] | null> {
  const root = process.env.DEMO_PHOTOS_DIR;
  if (!root) return null;
  const dir = path.join(root, sub);
  const files = (await fs.readdir(dir)).filter((f) => /\.jpe?g$/i.test(f)).sort();
  if (files.length < count)
    throw new Error(`${dir} needs at least ${count} JPEG files (found ${files.length}).`);
  return Promise.all(files.slice(0, count).map((f) => fs.readFile(path.join(dir, f))));
}

async function addPhoto(galleryId: string, filename: string, body: Buffer, position: string) {
  const photoId = uuidv7();
  const key = keys.original(galleryId, photoId, "jpg");
  await storage().put(key, body, { contentType: "image/jpeg" });
  await db().insert(t.photos).values({
    id: photoId,
    galleryId,
    position,
    originalKey: key,
    originalFilename: filename,
    originalBytes: body.length,
  });
  await enqueue("photo.process", { photoId }, { idempotencyKey: `photo:${photoId}:process` });
  return photoId;
}

async function main() {
  if (await ownerExists()) {
    console.error("This database already has an owner. Seed the demo into an empty database.");
    process.exitCode = 1;
    return;
  }
  const secret = env().GALLERYKIT_BOOTSTRAP_SECRET;
  if (!secret) throw new Error("Set GALLERYKIT_BOOTSTRAP_SECRET to seed the demo.");
  const session = await setupOwner(
    {
      secret,
      studioName: "Lumen Studio",
      name: "Demo Photographer",
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
    },
    { ip: "127.0.0.1", userAgent: "seed" },
  );
  const owner = (await adminFromSessionToken(session.token)) as Actor;
  await updateBranding(owner, {
    studioName: "Lumen Studio",
    websiteUrl: "https://example.com",
    websiteLinkLabel: "Back to lumen.example",
    defaultTheme: "monograph",
    defaultDownloadPolicy: "web",
    showCredit: true,
  });

  const wedding = await createGallery(owner, { title: "Maya & Theo", eventDate: "June 14, 2026" });
  await updateGallery(owner, wedding.id, {
    subtitle: "Ojai, California",
    description:
      "Thank you for letting us be part of your day. Tap the heart on your favorites — we'll start editing as soon as you send them.",
    downloadPolicy: "web",
  });
  const sections = [
    await createSection(owner, wedding.id, "Getting ready"),
    await createSection(owner, wedding.id, "Ceremony"),
    await createSection(owner, wedding.id, "Evening"),
  ];
  let pos: string | null = null;
  const weddingPhotos: string[] = [];
  const realWedding = await photoSet("wedding", 18);
  const realLake = await photoSet("lake", 9);
  for (let i = 0; i < 18; i++) {
    pos = generateKeyBetween(pos, null);
    weddingPhotos.push(
      await addPhoto(
        wedding.id,
        `MT_${String(4021 + i).padStart(4, "0")}.jpg`,
        realWedding?.[i] ?? (await sampleImage(i, i % 4 === 1)),
        pos,
      ),
    );
  }
  for (let s = 0; s < 3; s++)
    await movePhotosToSection(
      owner,
      wedding.id,
      weddingPhotos.slice(s * 6, s * 6 + 6),
      sections[s]!,
    );

  const editorial = await createGallery(owner, {
    title: realLake ? "Lake Country, Evening" : "Coastline, Autumn",
  });
  await updateGallery(owner, editorial.id, {
    theme: "darkroom",
    themeOptions: { layout: "grid" },
    visibility: "public",
    status: "published",
    subtitle: "Personal work",
    downloadPolicy: "none",
  });
  pos = null;
  for (let i = 0; i < 9; i++) {
    pos = generateKeyBetween(pos, null);
    await addPhoto(
      editorial.id,
      `${realLake ? "LAKE" : "COAST"}_${i + 1}.jpg`,
      realLake?.[i] ?? (await sampleImage(30 + i, i % 3 === 0)),
      pos,
    );
  }

  console.log("Processing sample photos…");
  await runForBudget(10 * 60_000, "worker");

  const link = await createShareLink(owner, wedding.id, { label: "Guests", allowDownloads: "web" });
  const client = await createProofingSession(owner, wedding.id, {
    clientName: "Maya",
    selectionLimit: 10,
    downloadPolicy: "web",
  });
  const entry = await enterWithToken("proofing", client.token, "127.0.0.1");
  const maya = (await visitorFromToken(wedding.id, entry.visitorToken))!;
  for (const id of weddingPhotos.filter((_, i) => i % 3 === 0)) await setFavorite(maya, id, true);
  await addComment(maya, weddingPhotos[2]!, "Love this one. Could it be a little warmer?");

  const [g] = await db().select().from(t.galleries).where(eq(t.galleries.id, editorial.id));
  console.log(`
Demo ready.
  Admin:          ${env().APP_URL}/admin/login  (${DEMO_EMAIL} / ${DEMO_PASSWORD})
  Client link:    ${client.url}
  Guest link:     ${link.url}
  Public gallery: ${env().APP_URL}/g/${g!.slug}
Start the app with DEMO_MODE=true to make the admin read-only.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());

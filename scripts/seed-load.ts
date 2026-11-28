/**
 * Development load fixture: clones an existing processed photo N times into a new gallery so page
 * performance can be measured with thousands of photos without processing them all.
 *   pnpm tsx scripts/seed-load.ts 2000
 */
import { and, eq, isNull } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import { closeDb, db, t } from "../src/server/db";
import { uuidv7 } from "../src/server/ids";
import { slugify } from "../src/server/services/galleries";

const count = Number(process.argv[2] ?? 2000);
const [source] = await db()
  .select()
  .from(t.photos)
  .where(and(eq(t.photos.status, "ready"), isNull(t.photos.deletedAt)))
  .limit(1);
if (!source) throw new Error("Seed the demo first: no processed photo to clone.");
const variants = await db()
  .select()
  .from(t.photoVariants)
  .where(eq(t.photoVariants.photoId, source.id));
const galleryId = uuidv7();
const title = `Load test ${count}`;
await db()
  .insert(t.galleries)
  .values({
    id: galleryId,
    slug: `${slugify(title)}-${galleryId.slice(-6)}`,
    title,
    status: "published",
    visibility: "public",
  });
let pos: string | null = null;
for (let i = 0; i < count; i += 500) {
  const photos = [];
  const vs = [];
  for (let j = i; j < Math.min(count, i + 500); j++) {
    pos = generateKeyBetween(pos, null);
    const id = uuidv7();
    photos.push({
      ...source,
      id,
      galleryId,
      sectionId: null,
      position: pos,
      originalFilename: `LOAD_${String(j).padStart(5, "0")}.jpg`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    for (const v of variants) vs.push({ ...v, id: uuidv7(), photoId: id });
  }
  await db().insert(t.photos).values(photos);
  await db().insert(t.photoVariants).values(vs);
}
console.log(`Created gallery ${galleryId} with ${count} photos`);
await closeDb();

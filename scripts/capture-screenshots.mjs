// Captures marketing screenshots from a running local GalleryKit with the demo data
// (pnpm db:seed-demo). Usage: node scripts/capture-screenshots.mjs [outDir]
import { chromium } from "@playwright/test";
import sharp from "sharp";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2] ?? "site/img";
const browser = await chromium.launch();
const shot = async (page, name) => {
  // Hide the Next.js development badge if this is a dev server.
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((n) => n.remove()));
  const png = await page.screenshot();
  await sharp(png).webp({ quality: 80 }).toFile(`${OUT}/${name}.webp`);
};
const settle = (page, ms = 1500) => page.waitForTimeout(ms);
// Scroll so the first section heading sits just below the top edge. Repeated after a pause
// because images above it can still change the layout while they load.
const toFirstSection = async (page) => {
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => {
      const h = document.querySelector(".sec-title");
      if (h) window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 12);
    });
    await settle(page, 1200);
  }
};

// Photographer
const admin = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
});
const a = await admin.newPage();
await a.goto(`${BASE}/admin/login`);
await a.getByLabel("Email").fill("demo@gallerykit.test");
await a.getByLabel("Password").fill("demo-password-123");
await a.getByRole("button", { name: "Sign in" }).click();
await a.waitForURL(`${BASE}/admin`);
await settle(a);
await shot(a, "admin-galleries");
await a
  .getByRole("link", { name: /Maya & Theo/ })
  .first()
  .click();
await a.waitForURL(/\/admin\/galleries\//);
await settle(a, 2500);
await shot(a, "admin-editor");
await a.getByRole("button", { name: "Share" }).click();
await a.getByLabel("Client name").fill("Maya");
await a.getByRole("button", { name: "Create client link" }).click();
const clientLink = await a.locator("#copy-url").inputValue();
await settle(a, 500);
await shot(a, "admin-share");
await a.goto(`${BASE}/admin/clients`);
// The demo client who has already picked photos.
await a
  .getByRole("row")
  .filter({ hasText: "of 10" })
  .getByRole("link", { name: "Maya" })
  .first()
  .click();
await settle(a, 2500);
await shot(a, "admin-picks");
await a.goto(`${BASE}/admin/settings`);
await a.getByRole("heading", { name: "Watermark" }).scrollIntoViewIfNeeded();
await a.evaluate(() => window.scrollBy(0, -80));
await settle(a, 2000);
await shot(a, "admin-watermark");

// Client
const client = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const c = await client.newPage();
await c.goto(clientLink);
await c.waitForURL(/\/g\//);
await settle(c, 3000);
await shot(c, "client-cover");
await toFirstSection(c);
const hearts = c.getByRole("button", { name: /to your picks/ });
for (let i = 0; i < 3; i++)
  await hearts
    .nth(i * 2)
    .click()
    .catch(() => {});
// A shorter window: the first set's heading, one full row and the picks bar, without the
// half-empty second row a 1440x900 window would show.
await c.setViewportSize({ width: 1440, height: 504 });
await toFirstSection(c);
await shot(c, "client-grid");
await c.setViewportSize({ width: 1440, height: 900 });
await c
  .getByRole("button", { name: /^Open / })
  .nth(2)
  .click();
await settle(c, 2500);
await shot(c, "client-viewer");

const phone = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const m = await phone.newPage();
await m.goto(clientLink);
await settle(m, 3000);
await m.evaluate(() => {
  for (const i of document.images) i.loading = "eager";
});
await settle(m, 2000);
await toFirstSection(m);
await shot(m, "client-mobile");

const pub = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await pub.newPage();
// The public demo gallery (its slug follows the seed: real photos or generated ones).
await p.goto(`${BASE}/g/${process.env.PUBLIC_GALLERY_SLUG ?? "lake-country-evening"}`);
await settle(p, 3000);
await shot(p, "public-darkroom");

await browser.close();
console.log("saved to", OUT);

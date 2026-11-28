import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_BOOTSTRAP } from "../../playwright.config";

test.describe.configure({ mode: "serial" });

const OWNER = { email: "owner@example.test", password: "e2e-owner-password" };

async function a11y(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(serious.map((v) => `${label}: ${v.id} — ${v.help}`)).toEqual([]);
}

async function photo(name: string, color: string) {
  return {
    name,
    mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 1600, height: 1067, channels: 3, background: color } })
      .jpeg()
      .toBuffer(),
  };
}

let clientLink = "";

test("first-run setup is protected by the bootstrap secret", async ({ page }) => {
  const res = await page.goto("/setup");
  expect(res?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(res?.headers()["cache-control"]).toContain("no-store");
  await a11y(page, "setup");
  await page.getByLabel("Setup secret").fill("wrong-secret");
  await page.getByLabel("Studio name").fill("Lumen Studio");
  await page.getByLabel("Your name").fill("Olivia Owner");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page.locator(".banner[role=alert]")).toContainText("setup secret isn't right");
  // What was typed is kept after an error.
  await expect(page.getByLabel("Studio name")).toHaveValue("Lumen Studio");
  await page.getByLabel("Setup secret").fill(E2E_BOOTSTRAP);
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page.getByRole("heading", { name: "Galleries" })).toBeVisible();
  // Setup is closed for good once an owner exists.
  expect((await page.goto("/setup"))?.status()).toBe(404);
});

test("photographer creates a gallery, uploads, and shares with a client", async ({ page }) => {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Galleries" })).toBeVisible();
  await a11y(page, "galleries");

  await page.getByRole("button", { name: "New gallery" }).first().click();
  await page.getByLabel("Name").fill("Coastal Elopement");
  await page.getByRole("button", { name: "Create gallery" }).click();
  await expect(page.getByRole("heading", { name: "Coastal Elopement" })).toBeVisible();

  await page
    .locator('input[type="file"]')
    .setInputFiles([
      await photo("DSC_0001.jpg", "#3a5a78"),
      await photo("DSC_0002.jpg", "#b07a4a"),
    ]);
  await expect(page.getByText("Uploaded 2 of 2")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".pg-item img")).toHaveCount(2, { timeout: 60_000 });
  await a11y(page, "gallery editor");

  await page.getByRole("button", { name: "Share" }).click();
  await page.getByLabel("Client name").fill("Anna Smith");
  await page.getByRole("button", { name: "Create client link" }).click();
  clientLink = await page.locator("#copy-url").inputValue();
  expect(clientLink).toMatch(/\/p\//);
});

test("client opens the link, picks favorites, and sends them", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(clientLink);
  // The token is exchanged for a cookie and removed from the address bar.
  await expect(page).toHaveURL(/\/g\/coastal-elopement$/);
  expect((await page.request.get(page.url())).headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByRole("heading", { name: "Coastal Elopement" })).toBeVisible();
  await a11y(page, "client gallery");

  await page
    .getByRole("button", { name: /Add .* to your picks/ })
    .first()
    .click();
  await expect(page.getByText("1 picked")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Send my picks" }).click();
  await expect(page.getByText("Sent to Lumen Studio")).toBeVisible();

  // Viewer is keyboard-operable.
  await page
    .getByRole("button", { name: /^Open / })
    .first()
    .click();
  await expect(page.getByRole("dialog", { name: /Photo 1 of 2/ })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog", { name: /Photo 2 of 2/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await context.close();
});

test("strangers can't see unlisted galleries or the admin", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/g/coastal-elopement");
  await expect(page.getByRole("heading", { name: "This gallery isn't available" })).toBeVisible();
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
  const api = await page.request.post("/api/uploads", {
    data: {},
    headers: { origin: "https://evil.example" },
  });
  expect(api.status()).toBe(403);
  await context.close();
});

test("photographer sees the client's picks", async ({ page }) => {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("cell", { name: /Anna Smith/ })).toBeVisible();
  await expect(page.getByText("Sent picks")).toBeVisible();
  // Selling is off: no Orders link, and the page itself is a 404 (module enforcement, ADR-0014).
  await expect(page.getByRole("link", { name: "Orders" })).toHaveCount(0);
  expect((await page.goto("/admin/orders"))?.status()).toBe(404);
});

import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 3100;
const DB_PORT = 5499;
export const E2E_BOOTSTRAP = "e2e-bootstrap-secret-0001";

const env = {
  NEXT_DIST_DIR: ".next-e2e",
  APP_URL: `http://localhost:${PORT}`,
  DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`,
  DATABASE_POOL_MAX: "1",
  SESSION_SECRET: "e2e-session-secret-e2e-session-secret-0000",
  GALLERYKIT_BOOTSTRAP_SECRET: E2E_BOOTSTRAP,
  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: mkdtempSync(join(tmpdir(), "gk-e2e-")),
  JOB_RUNNER_MODE: "embedded",
  JOB_CONCURRENCY: "1",
  DEV_DB_PORT: String(DB_PORT),
};

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  // The dev server compiles each route on first visit, which is slow on CI runners.
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: env.APP_URL, trace: "retain-on-failure" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm db:dev --memory",
      port: DB_PORT,
      env,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `node --conditions=react-server --import tsx scripts/migrate.ts && pnpm next dev -p ${PORT}`,
      url: `${env.APP_URL}/api/health`,
      env,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});

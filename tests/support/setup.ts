import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll } from "vitest";
import { setDb, type Db } from "@/server/db";
import * as schema from "@/server/db/schema";
import { setEnvForTests } from "@/server/env";

export const storageDir = mkdtempSync(join(tmpdir(), "gk-storage-"));

setEnvForTests({
  NODE_ENV: "test",
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "pglite://memory",
  SESSION_SECRET: "test-secret-test-secret-test-secret-0123",
  GALLERYKIT_BOOTSTRAP_SECRET: "bootstrap-secret-123",
  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: storageDir,
});

let client: PGlite;

beforeAll(async () => {
  client = await PGlite.create();
  const instance = drizzle(client, { schema });
  await migrate(instance, { migrationsFolder: "./drizzle" });
  setDb(instance as unknown as Db);
});

afterAll(async () => {
  await client?.close();
});

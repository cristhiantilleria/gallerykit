/**
 * Local development database without Docker or a native PostgreSQL install.
 * Runs PGlite (PostgreSQL compiled to WebAssembly) behind a Postgres-protocol socket.
 *
 *   pnpm db:dev            # persistent, data in .data/pglite
 *   pnpm db:dev --memory   # throwaway (used by e2e tests)
 *
 * Production must use a real PostgreSQL server.
 */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { mkdirSync } from "node:fs";

const memory = process.argv.includes("--memory");
const port = Number(process.env.DEV_DB_PORT ?? 5433);
if (!memory) mkdirSync(".data", { recursive: true });

const db = await PGlite.create(memory ? undefined : ".data/pglite");
const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 32 });
await server.start();
console.log(
  `Dev database ready: postgres://postgres:postgres@127.0.0.1:${port}/postgres${memory ? " (in-memory)" : ""}`,
);

const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

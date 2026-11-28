/**
 * Background job worker (ADR-0005, mode "worker"). Run alongside the web server:
 *   pnpm worker
 * Processes photos, builds download archives, sends email and runs hourly cleanup.
 */
import { closeDb } from "./server/db";
import { env } from "./server/env";
import { runWorker } from "./server/jobs/runner";

const e = env();
const controller = new AbortController();
const log = (m: string) => console.log(`[worker ${new Date().toISOString()}] ${m}`);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    log(`${sig} received, finishing current jobs…`);
    controller.abort();
  });
}

log(`Starting with concurrency ${e.JOB_CONCURRENCY}`);
await runWorker(e.JOB_CONCURRENCY, log, controller.signal);
await closeDb();
log("Stopped");

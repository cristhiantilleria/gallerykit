import "server-only";
import { hostname } from "node:os";
import { db, t } from "../db";
import { APP_VERSION } from "../env";
import { handlers } from "./handlers";
import {
  claim,
  enqueue,
  markFailed,
  markSucceeded,
  recoverExpiredLeases,
  type JobRow,
} from "./queue";

/** Longest job lease; a crashed runner's job is retried after this. */
const LEASE_SECONDS = 900;

export const runnerId = (mode: string) => `${mode}:${hostname()}:${process.pid}`;

async function runJob(job: JobRow, log: (m: string) => void) {
  const handler = handlers[job.type];
  if (!handler) {
    await markFailed(
      { ...job, attempts: job.maxAttempts },
      new Error(`No handler for job type ${job.type}`),
    );
    return;
  }
  const started = Date.now();
  try {
    await handler.run(job.payload);
    await markSucceeded(job.id);
    log(`✓ ${job.type} #${job.id} (${Date.now() - started} ms)`);
  } catch (err) {
    const { dead } = await markFailed(job, err);
    const message = err instanceof Error ? err.message : String(err);
    log(
      `✗ ${job.type} #${job.id} attempt ${job.attempts}: ${message}${dead ? " — giving up" : " — will retry"}`,
    );
    if (dead) await handler.onDead?.(job.payload, message).catch(() => {});
  }
}

/** Periodic work, enqueued idempotently so multiple runners don't duplicate it. */
export async function scheduleMaintenance() {
  const hour = new Date().toISOString().slice(0, 13);
  await enqueue(
    "maintenance.cleanup",
    {},
    { idempotencyKey: `cleanup:${hour}`, priority: 9, maxAttempts: 2 },
  );
}

export async function heartbeat(id: string, mode: "worker" | "tick") {
  // "embedded" runs the same loop as "worker", inside the web process.
  await db()
    .insert(t.jobRunnerHeartbeats)
    .values({ runnerId: id, mode, version: APP_VERSION, lastSeenAt: new Date() })
    .onConflictDoUpdate({
      target: t.jobRunnerHeartbeats.runnerId,
      set: { lastSeenAt: new Date(), version: APP_VERSION },
    });
}

/**
 * Tick mode (serverless): run jobs one at a time until the time budget is spent or the queue is
 * empty. A job is only started if at least `reserveMs` remains.
 */
export async function runForBudget(
  budgetMs: number,
  mode: "worker" | "tick" = "tick",
  log: (m: string) => void = () => {},
) {
  const id = runnerId(mode);
  const deadline = Date.now() + budgetMs;
  await heartbeat(id, mode);
  await recoverExpiredLeases();
  await scheduleMaintenance();
  let ran = 0;
  while (Date.now() < deadline - 5_000) {
    const job = await claim(id, LEASE_SECONDS);
    if (!job) break;
    await runJob(job, log);
    ran++;
  }
  return { ran };
}

/** Worker mode: N concurrent loops, polling with backoff when idle. */
export async function runWorker(
  concurrency: number,
  log: (m: string) => void,
  signal: AbortSignal,
) {
  const id = runnerId("worker");
  const beat = setInterval(() => {
    heartbeat(id, "worker").catch(() => {});
    recoverExpiredLeases().catch(() => {});
    scheduleMaintenance().catch(() => {});
  }, 30_000);
  await heartbeat(id, "worker");
  await recoverExpiredLeases();
  await scheduleMaintenance();
  const loop = async (n: number) => {
    let idle = 500;
    while (!signal.aborted) {
      const job = await claim(`${id}#${n}`, LEASE_SECONDS).catch((e) => {
        log(`Claim failed: ${e instanceof Error ? e.message : e}`);
        return null;
      });
      if (job) {
        idle = 500;
        await runJob(job, log);
      } else {
        await new Promise((r) => setTimeout(r, idle));
        idle = Math.min(5_000, idle * 2);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, (_, n) => loop(n)));
  clearInterval(beat);
}

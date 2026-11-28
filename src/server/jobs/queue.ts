import "server-only";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db, t, type Executor } from "../db";

export type JobRow = typeof t.jobs.$inferSelect;

/** Thrown by handlers for failures that retrying cannot fix (e.g. a corrupt image). */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

export type EnqueueOptions = {
  idempotencyKey?: string;
  runAfter?: Date;
  priority?: number;
  maxAttempts?: number;
};

/** Enqueue a job. With an idempotency key, enqueuing the same work twice is a no-op. */
export async function enqueue(
  type: string,
  payload: Record<string, unknown>,
  opts: EnqueueOptions = {},
  tx: Executor = db(),
) {
  await tx
    .insert(t.jobs)
    .values({
      type,
      payload,
      idempotencyKey: opts.idempotencyKey,
      runAfter: opts.runAfter ?? new Date(),
      priority: opts.priority ?? 5,
      maxAttempts: opts.maxAttempts ?? 5,
    })
    .onConflictDoNothing({ target: t.jobs.idempotencyKey });
}

/** Re-enqueue work under an idempotency key that may belong to a finished job. */
export async function requeue(
  type: string,
  payload: Record<string, unknown>,
  idempotencyKey: string,
) {
  await db()
    .insert(t.jobs)
    .values({ type, payload, idempotencyKey })
    .onConflictDoUpdate({
      target: t.jobs.idempotencyKey,
      set: {
        status: "queued",
        attempts: 0,
        runAfter: new Date(),
        lastError: null,
        finishedAt: null,
        payload,
      },
      where: sql`${t.jobs.status} in ('succeeded', 'failed', 'dead')`,
    });
}

/** Claims the next runnable job with a lease (FOR UPDATE SKIP LOCKED — ADR-0005). */
export async function claim(runnerId: string, leaseSeconds: number): Promise<JobRow | null> {
  const next = db()
    .select({ id: t.jobs.id })
    .from(t.jobs)
    .where(and(eq(t.jobs.status, "queued"), lte(t.jobs.runAfter, new Date())))
    .orderBy(asc(t.jobs.priority), asc(t.jobs.runAfter), asc(t.jobs.id))
    .limit(1)
    .for("update", { skipLocked: true });
  const rows = await db()
    .update(t.jobs)
    .set({
      status: "running",
      attempts: sql`${t.jobs.attempts} + 1`,
      lockedBy: runnerId,
      leaseExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
    })
    .where(and(inArray(t.jobs.id, next), eq(t.jobs.status, "queued")))
    .returning();
  return rows[0] ?? null;
}

/** Jobs whose runner died mid-way go back to the queue (or dead-letter when out of attempts). */
export async function recoverExpiredLeases() {
  await db()
    .update(t.jobs)
    .set({
      status: sql`case when ${t.jobs.attempts} >= ${t.jobs.maxAttempts} then 'dead' else 'queued' end`,
      lastError: sql`coalesce(${t.jobs.lastError}, 'Runner stopped before finishing (lease expired)')`,
      lockedBy: null,
      leaseExpiresAt: null,
    })
    .where(and(eq(t.jobs.status, "running"), lte(t.jobs.leaseExpiresAt, new Date())));
}

export async function markSucceeded(id: number) {
  await db()
    .update(t.jobs)
    .set({ status: "succeeded", finishedAt: new Date(), leaseExpiresAt: null, lastError: null })
    .where(eq(t.jobs.id, id));
}

/** Exponential backoff with jitter: ~15s, 1m, 4m, 16m … capped at 1h. */
export function backoffMs(attempt: number): number {
  const base = Math.min(3600_000, 15_000 * 4 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.75 + Math.random() * 0.5));
}

export async function markFailed(job: JobRow, error: unknown) {
  const permanent = error instanceof PermanentJobError;
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
  const outOfAttempts = job.attempts >= job.maxAttempts;
  await db()
    .update(t.jobs)
    .set(
      permanent || outOfAttempts
        ? { status: "dead", lastError: message, finishedAt: new Date(), leaseExpiresAt: null }
        : {
            status: "queued",
            lastError: message,
            runAfter: new Date(Date.now() + backoffMs(job.attempts)),
            leaseExpiresAt: null,
            lockedBy: null,
          },
    )
    .where(eq(t.jobs.id, job.id));
  return { dead: permanent || outOfAttempts, permanent };
}

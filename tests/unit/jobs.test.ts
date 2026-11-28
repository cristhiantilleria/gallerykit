import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, t } from "@/server/db";
import {
  backoffMs,
  claim,
  enqueue,
  markFailed,
  PermanentJobError,
  recoverExpiredLeases,
} from "@/server/jobs/queue";

const jobsOfType = (type: string) => db().select().from(t.jobs).where(eq(t.jobs.type, type));

describe("job queue", () => {
  it("deduplicates by idempotency key", async () => {
    await enqueue("test.dedupe", { n: 1 }, { idempotencyKey: "k1" });
    await enqueue("test.dedupe", { n: 2 }, { idempotencyKey: "k1" });
    expect(await jobsOfType("test.dedupe")).toHaveLength(1);
  });

  it("two runners never claim the same job", async () => {
    await enqueue("test.claim", {}, { priority: 0 });
    const [a, b] = await Promise.all([claim("r1", 60), claim("r2", 60)]);
    expect([a, b].filter((j) => j?.type === "test.claim")).toHaveLength(1);
  });

  it("retries transient failures with backoff, dead-letters after max attempts", async () => {
    await enqueue("test.retry", {}, { maxAttempts: 2, priority: 0 });
    let job = (await claim("r", 60))!;
    expect(job.type).toBe("test.retry");
    expect((await markFailed(job, new Error("network"))).dead).toBe(false);
    const [queued] = await jobsOfType("test.retry");
    expect(queued!.status).toBe("queued");
    expect(queued!.runAfter.getTime()).toBeGreaterThan(Date.now());
    await db()
      .update(t.jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(t.jobs.id, job.id));
    job = (await claim("r", 60))!;
    expect((await markFailed(job, new Error("network"))).dead).toBe(true);
    expect((await jobsOfType("test.retry"))[0]!.status).toBe("dead");
  });

  it("does not retry permanent failures", async () => {
    await enqueue("test.permanent", {}, { priority: 0 });
    const job = (await claim("r", 60))!;
    expect((await markFailed(job, new PermanentJobError("corrupt"))).dead).toBe(true);
  });

  it("requeues jobs whose runner died (expired lease)", async () => {
    await enqueue("test.lease", {}, { priority: 0 });
    const job = (await claim("r", 60))!;
    await db()
      .update(t.jobs)
      .set({ leaseExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(t.jobs.id, job.id));
    await recoverExpiredLeases();
    expect((await jobsOfType("test.lease"))[0]!.status).toBe("queued");
  });

  it("backoff grows and is capped", () => {
    expect(backoffMs(1)).toBeLessThan(backoffMs(3));
    expect(backoffMs(20)).toBeLessThanOrEqual(3600_000 * 1.25);
  });
});

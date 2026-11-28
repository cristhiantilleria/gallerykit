/**
 * Server start-up: validates configuration so misconfiguration fails fast with a clear message,
 * and in JOB_RUNNER_MODE=embedded starts the job runner inside the web process.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build")
    return;
  const { env } = await import("./server/env");
  const e = env();
  if (e.JOB_RUNNER_MODE === "embedded") {
    const g = globalThis as unknown as { __gkEmbeddedWorker?: boolean };
    if (g.__gkEmbeddedWorker) return;
    g.__gkEmbeddedWorker = true;
    const { runWorker } = await import("./server/jobs/runner");
    const log = (m: string) => console.log(`[jobs] ${m}`);
    void runWorker(e.JOB_CONCURRENCY, log, new AbortController().signal).catch((err) =>
      console.error("[jobs] stopped", err),
    );
  }
}

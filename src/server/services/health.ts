import "server-only";
import { count, desc, eq, sql } from "drizzle-orm";
import { emailConfigured, verifyEmail } from "@/integrations/email";
import { stripe } from "@/integrations/stripe";
import { storage } from "@/integrations/storage";
import { db, t } from "../db";
import { env } from "../env";
import { requireAdmin, type Actor } from "../policy";
import { stripeConfigured } from "../settings";

export type Check = {
  id: string;
  label: string;
  status: "ok" | "warning" | "error" | "off";
  detail: string;
  fix?: string;
};

export async function liveness(): Promise<boolean> {
  try {
    await db().execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Integration health for the admin System page. Each failing check says what to do in plain
 * language (DESIGN.md principle 5).
 */
export async function systemHealth(actor: Actor, opts: { deep?: boolean } = {}): Promise<Check[]> {
  requireAdmin(actor);
  return runChecks(opts);
}

/** Shared by the System page (admins) and `pnpm gk:doctor` (server operators). */
export async function runChecks(opts: { deep?: boolean } = {}): Promise<Check[]> {
  const e = env();
  const checks: Check[] = [];

  try {
    const res = await db().execute(
      sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
    );
    const rows = (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as { n: number }[];
    checks.push({
      id: "database",
      label: "Database",
      status: "ok",
      detail: `Connected · ${rows[0]?.n ?? 0} migrations applied`,
    });
  } catch (err) {
    checks.push({
      id: "database",
      label: "Database",
      status: "error",
      detail: String(err),
      fix: "Check DATABASE_URL and that PostgreSQL is running, then run `pnpm db:migrate`.",
    });
  }

  const s = storage();
  try {
    const key = `health/${Date.now()}.txt`;
    await s.put(key, Buffer.from("ok"), { contentType: "text/plain" });
    const body = await s.getBuffer(key);
    await s.delete([key]);
    if (body.toString() !== "ok") throw new Error("Read-back mismatch");
    checks.push({
      id: "storage",
      label: "Photo storage",
      status: e.STORAGE_DRIVER === "local" ? "warning" : "ok",
      detail:
        e.STORAGE_DRIVER === "local"
          ? "Local disk (development/demo only)"
          : `S3 bucket “${e.S3_BUCKET}” · write, read and delete work`,
      fix:
        e.STORAGE_DRIVER === "local"
          ? "Use an S3-compatible bucket in production (see docs/INSTALL.md)."
          : undefined,
    });
  } catch (err) {
    checks.push({
      id: "storage",
      label: "Photo storage",
      status: "error",
      detail: err instanceof Error ? err.message : String(err),
      fix: "Check the S3_* settings and that the access key can read, write and delete in the bucket.",
    });
  }

  checks.push(await corsCheck());

  const [beat] = await db()
    .select()
    .from(t.jobRunnerHeartbeats)
    .orderBy(desc(t.jobRunnerHeartbeats.lastSeenAt))
    .limit(1);
  const [queued] = await db()
    .select({ n: count() })
    .from(t.jobs)
    .where(eq(t.jobs.status, "queued"));
  const [dead] = await db().select({ n: count() }).from(t.jobs).where(eq(t.jobs.status, "dead"));
  const ageMs = beat ? Date.now() - beat.lastSeenAt.getTime() : Infinity;
  const staleAfter = e.JOB_RUNNER_MODE === "tick" ? 5 * 60_000 : 2 * 60_000;
  checks.push({
    id: "jobs",
    label: "Photo processing",
    status: ageMs > staleAfter ? "error" : (dead?.n ?? 0) > 0 ? "warning" : "ok",
    detail: `${beat ? `Last active ${Math.round(ageMs / 1000)}s ago (${beat.mode})` : "Never ran"} · ${queued?.n ?? 0} waiting · ${dead?.n ?? 0} failed`,
    fix:
      ageMs > staleAfter
        ? e.JOB_RUNNER_MODE === "worker"
          ? "Start the worker: `pnpm worker` (or the worker container)."
          : e.JOB_RUNNER_MODE === "embedded"
            ? "Restart the web server; jobs run inside it."
            : "Check the cron job that calls /api/jobs/tick."
        : (dead?.n ?? 0) > 0
          ? "Open the gallery with failed photos and press Retry."
          : undefined,
  });

  if (stripeConfigured() && opts.deep) {
    const problem = await verifyStripeKey();
    if (problem) {
      checks.push({
        id: "stripe-key",
        label: "Stripe key",
        status: "error",
        detail: problem,
        fix: "Copy the secret key again from Stripe → Developers → API keys.",
      });
    } else {
      checks.push({
        id: "stripe-key",
        label: "Stripe key",
        status: "ok",
        detail: `Accepted by Stripe (${e.STRIPE_SECRET_KEY!.startsWith("sk_live_") ? "LIVE mode" : "test mode"})`,
      });
    }
  }
  if (stripeConfigured()) {
    const [last] = await db()
      .select()
      .from(t.stripeEvents)
      .orderBy(desc(t.stripeEvents.receivedAt))
      .limit(1);
    checks.push({
      id: "stripe",
      label: "Payments (Stripe)",
      status: "ok",
      detail: last
        ? `Last webhook ${last.receivedAt.toISOString()}`
        : "Configured · no webhooks received yet",
      fix: last
        ? undefined
        : `In Stripe, add a webhook to ${e.APP_URL}/api/webhooks/stripe for checkout.session.* and charge.refunded.`,
    });
  } else {
    checks.push({
      id: "stripe",
      label: "Payments (Stripe)",
      status: "off",
      detail: "Not set up — selling is unavailable",
      fix: "Optional. Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to sell downloads.",
    });
  }

  if (emailConfigured()) {
    const problem = opts.deep ? await verifyEmail() : null;
    checks.push({
      id: "email",
      label: "Email",
      status: problem ? "error" : "ok",
      detail: problem ?? (opts.deep ? "SMTP connection verified" : "Configured"),
      fix: problem ? "Check SMTP_URL and EMAIL_FROM." : undefined,
    });
  } else {
    checks.push({
      id: "email",
      label: "Email",
      status: "off",
      detail: "Not set up — copy links to send them yourself",
      fix: "Optional. Add SMTP_URL and EMAIL_FROM to send invitations automatically.",
    });
  }

  checks.push({
    id: "https",
    label: "Secure address",
    status: e.APP_URL.startsWith("https://")
      ? "ok"
      : e.NODE_ENV === "production"
        ? "error"
        : "warning",
    detail: e.APP_URL,
    fix: e.APP_URL.startsWith("https://")
      ? undefined
      : "Serve GalleryKit over HTTPS and set APP_URL to the https:// address (docs/DOMAINS.md).",
  });
  return checks;
}

/**
 * Direct uploads fail without bucket CORS, and it's the most common install mistake. Checks that a
 * rule allows PUT and GET from APP_URL's origin and exposes ETag.
 */
export async function corsCheck(): Promise<Check> {
  const e = env();
  const s = storage();
  if (e.STORAGE_DRIVER === "local" || !s.corsRules) {
    return {
      id: "cors",
      label: "Bucket CORS",
      status: "off",
      detail: "Not needed for local storage",
    };
  }
  const origin = new URL(e.APP_URL).origin;
  const rules = await s.corsRules();
  const fix = `Add a CORS rule on the bucket allowing ${origin} with methods GET and PUT and exposing the ETag header (docs/INSTALL.md § Set up the bucket).`;
  if (rules === null) {
    return {
      id: "cors",
      label: "Bucket CORS",
      status: "warning",
      detail: "Couldn't read the bucket's CORS rules (the key may not be allowed to)",
      fix: `If uploads fail, check: ${fix}`,
    };
  }
  const match = rules.find(
    (r) =>
      (r.origins.includes(origin) || r.origins.includes("*")) &&
      r.methods.includes("PUT") &&
      r.methods.includes("GET"),
  );
  if (!match)
    return {
      id: "cors",
      label: "Bucket CORS",
      status: "error",
      detail: `No rule allows uploads from ${origin}`,
      fix,
    };
  if (!match.exposeHeaders.includes("etag") && !match.exposeHeaders.includes("*")) {
    return {
      id: "cors",
      label: "Bucket CORS",
      status: "error",
      detail: "Uploads are allowed but the ETag header isn't exposed",
      fix,
    };
  }
  return {
    id: "cors",
    label: "Bucket CORS",
    status: "ok",
    detail: `Uploads allowed from ${origin}`,
  };
}

export function overallStatus(checks: Check[]): "ok" | "warning" | "error" {
  if (checks.some((c) => c.status === "error")) return "error";
  if (checks.some((c) => c.status === "warning")) return "warning";
  return "ok";
}

/** Cheap status for the admin header dot: only speaks up when something needs attention. */
export async function quickStatus(
  actor: Actor,
): Promise<{ status: "ok" | "warning" | "error"; label: string }> {
  requireAdmin(actor);
  const e = env();
  const [beat] = await db()
    .select()
    .from(t.jobRunnerHeartbeats)
    .orderBy(desc(t.jobRunnerHeartbeats.lastSeenAt))
    .limit(1);
  const ageMs = beat ? Date.now() - beat.lastSeenAt.getTime() : Infinity;
  const [queued] = await db()
    .select({ n: count() })
    .from(t.jobs)
    .where(eq(t.jobs.status, "queued"));
  const staleAfter = e.JOB_RUNNER_MODE === "tick" ? 5 * 60_000 : 2 * 60_000;
  if (ageMs > staleAfter && (queued?.n ?? 0) > 0)
    return { status: "error", label: "Photos aren't being processed" };
  const [dead] = await db().select({ n: count() }).from(t.jobs).where(eq(t.jobs.status, "dead"));
  if ((dead?.n ?? 0) > 0)
    return { status: "warning", label: `${dead!.n} task${dead!.n === 1 ? "" : "s"} failed` };
  if (e.NODE_ENV === "production" && !e.APP_URL.startsWith("https://"))
    return { status: "error", label: "Not using HTTPS" };
  return { status: "ok", label: "All good" };
}

async function verifyStripeKey(): Promise<string | null> {
  try {
    await stripe().balance.retrieve();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

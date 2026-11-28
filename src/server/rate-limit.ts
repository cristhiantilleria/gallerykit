import "server-only";
import { sql } from "drizzle-orm";
import { db, t } from "./db";
import { AppError } from "./errors";

export type Limit = { limit: number; windowSeconds: number };

export const LIMITS = {
  login: { limit: 10, windowSeconds: 15 * 60 },
  loginEmail: { limit: 5, windowSeconds: 15 * 60 },
  setup: { limit: 5, windowSeconds: 15 * 60 },
  unlock: { limit: 10, windowSeconds: 15 * 60 },
  visitorWrite: { limit: 300, windowSeconds: 60 },
  checkout: { limit: 20, windowSeconds: 15 * 60 },
} satisfies Record<string, Limit>;

/**
 * Fixed-window counter persisted in PostgreSQL (ADR-0002), so limits survive restarts and are
 * shared across processes. Throws AppError("rate_limited") when exceeded.
 */
export async function rateLimit(key: string, { limit, windowSeconds }: Limit): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = new Date((nowSec - (nowSec % windowSeconds)) * 1000);
  const [row] = await db()
    .insert(t.rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [t.rateLimits.key, t.rateLimits.windowStart],
      set: { count: sql`${t.rateLimits.count} + 1` },
    })
    .returning({ count: t.rateLimits.count });
  if ((row?.count ?? 0) > limit) {
    throw new AppError("rate_limited", "Too many attempts. Wait a few minutes and try again.");
  }
}

export async function cleanupRateLimits(olderThanSeconds = 24 * 3600) {
  await db()
    .delete(t.rateLimits)
    .where(sql`${t.rateLimits.windowStart} < now() - make_interval(secs => ${olderThanSeconds})`);
}

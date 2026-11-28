import "server-only";
import { headers } from "next/headers";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import type { RequestContext } from "@/server/services/auth";

/**
 * Client IP from the reverse proxy. GalleryKit expects to run behind exactly one trusted proxy
 * (Caddy, a platform router); the left-most X-Forwarded-For entry is used.
 */
export async function requestContext(): Promise<RequestContext> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return { ip, userAgent: h.get("user-agent") };
}

/** CSRF protection for mutating route handlers: the Origin must be this app. */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(env().APP_URL).origin) {
    throw new AppError("forbidden", "Cross-site request blocked.");
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { storageOrigin } from "@/shared/storage-origin";

/**
 * Security headers for every response (ARCHITECTURE.md § Caching and headers):
 * nonce-based CSP, no framing, no MIME sniffing, and no-store for anything access-controlled.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const media = storageOrigin(process.env) ?? "";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used for photo aspect ratios and brand tokens.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${media}`.trim(),
    `connect-src 'self' ${media}`.trim(),
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
    "frame-ancestors 'none'",
    ...(request.nextUrl.protocol === "https:" ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });

  const h = response.headers;
  h.set("Content-Security-Policy", csp);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  const path = request.nextUrl.pathname;
  const isPrivate = /^\/(admin|setup|g|s|p|o|d|api)(\/|$)/.test(path);
  // Gallery pages never send a referrer, so signed media URLs and slugs don't leak to other sites.
  h.set(
    "Referrer-Policy",
    /^\/(g|s|p|o)(\/|$)/.test(path) ? "no-referrer" : "strict-origin-when-cross-origin",
  );
  if (isPrivate) h.set("Cache-Control", "private, no-store, max-age=0");
  if (request.nextUrl.protocol === "https:")
    h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico).*)" }],
};

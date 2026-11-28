import "server-only";
import { NextResponse } from "next/server";
import { env } from "@/server/env";
import { enterWithToken } from "@/server/services/sharing";
import { setCookie, visitorCookieName } from "./cookies";
import { requestContext } from "./request";

/**
 * Exchanges a link token for a visitor cookie, then redirects to a token-free URL so the token
 * doesn't linger in browser history or leak via referrers.
 */
export async function enter(kind: "share" | "proofing", token: string) {
  try {
    const entry = await enterWithToken(kind, token, (await requestContext()).ip);
    await setCookie(visitorCookieName(entry.galleryId), entry.visitorToken, entry.expiresAt);
    return NextResponse.redirect(new URL(`/g/${entry.slug}`, env().APP_URL), 303);
  } catch {
    return NextResponse.redirect(new URL("/?link=invalid", env().APP_URL), 303);
  }
}

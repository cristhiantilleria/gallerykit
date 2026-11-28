import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { anonymous, type Actor } from "@/server/policy";
import { adminFromSessionToken } from "@/server/services/auth";
import { visitorFromToken } from "@/server/services/sharing";
import { adminCookieName, getCookie, visitorCookieName } from "./cookies";

/** The signed-in admin for this request, or null. Cached per request. */
export const currentAdmin = cache(async () =>
  adminFromSessionToken(await getCookie(adminCookieName())),
);

/** For admin pages: redirects to sign-in when there is no admin session. */
export async function requireAdminPage(): Promise<Extract<Actor, { kind: "admin" }>> {
  const admin = await currentAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}

/**
 * The actor viewing a client-facing gallery: an admin previewing, a visitor with a share/proofing
 * session for this gallery, or anonymous.
 */
export const galleryActor = cache(async (galleryId: string): Promise<Actor> => {
  const visitor = await visitorFromToken(galleryId, await getCookie(visitorCookieName(galleryId)));
  if (visitor) return visitor;
  return (await currentAdmin()) ?? anonymous;
});

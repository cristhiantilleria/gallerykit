import "server-only";
import { cookies } from "next/headers";
import { isSecureOrigin } from "@/server/env";

const prefix = () => (isSecureOrigin() ? "__Host-" : "");
export const adminCookieName = () => `${prefix()}gk_admin`;
/** Short-lived: a correct password waiting for the authenticator code. */
export const challengeCookieName = () => `${prefix()}gk_2step`;
export const visitorCookieName = (galleryId: string) =>
  `${prefix()}gk_v_${galleryId.replace(/-/g, "")}`;

const base = () => ({
  httpOnly: true,
  secure: isSecureOrigin(),
  sameSite: "lax" as const,
  path: "/",
});

export async function setCookie(name: string, value: string, expires: Date) {
  (await cookies()).set(name, value, { ...base(), expires });
}

export async function getCookie(name: string): Promise<string | undefined> {
  return (await cookies()).get(name)?.value;
}

export async function clearCookie(name: string) {
  (await cookies()).set(name, "", { ...base(), expires: new Date(0) });
}

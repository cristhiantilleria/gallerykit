"use server";

import { redirect } from "next/navigation";
import { acceptInvite, login, logout } from "@/server/services/auth";
import { runAction } from "@/web/action";
import { adminCookieName, clearCookie, getCookie, setCookie } from "@/web/cookies";
import { requestContext } from "@/web/request";

export async function loginAction(_: unknown, form: FormData) {
  const result = await runAction(async () => {
    const session = await login(
      { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") },
      await requestContext(),
    );
    await setCookie(adminCookieName(), session.token, session.expiresAt);
  });
  if (result.ok) redirect("/admin");
  return result;
}

export async function acceptInviteAction(_: unknown, form: FormData) {
  const result = await runAction(async () => {
    const session = await acceptInvite(
      {
        token: String(form.get("token") ?? ""),
        name: String(form.get("name") ?? ""),
        password: String(form.get("password") ?? ""),
      },
      await requestContext(),
    );
    await setCookie(adminCookieName(), session.token, session.expiresAt);
  });
  if (result.ok) redirect("/admin");
  return result;
}

export async function logoutAction() {
  await logout(await getCookie(adminCookieName()));
  await clearCookie(adminCookieName());
  redirect("/admin/login");
}

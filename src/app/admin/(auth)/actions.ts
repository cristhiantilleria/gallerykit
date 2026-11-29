"use server";

import { redirect } from "next/navigation";
import { acceptInvite, login, logout } from "@/server/services/auth";
import { runAction } from "@/web/action";
import { completeSecondStep } from "@/server/services/two-factor";
import {
  adminCookieName,
  challengeCookieName,
  clearCookie,
  getCookie,
  setCookie,
} from "@/web/cookies";
import { requestContext } from "@/web/request";

export async function loginAction(_: unknown, form: FormData) {
  const result = await runAction(async () => {
    const outcome = await login(
      { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") },
      await requestContext(),
    );
    if (outcome.secondStep) {
      await setCookie(
        challengeCookieName(),
        outcome.secondStep.token,
        outcome.secondStep.expiresAt,
      );
      return "second-step" as const;
    }
    await setCookie(adminCookieName(), outcome.token, outcome.expiresAt);
    return "signed-in" as const;
  });
  if (result.ok) redirect(result.data === "second-step" ? "/admin/login/verify" : "/admin");
  return result;
}

export async function verifySecondStepAction(_: unknown, form: FormData) {
  const result = await runAction(async () => {
    const session = await completeSecondStep(
      await getCookie(challengeCookieName()),
      String(form.get("code") ?? ""),
      await requestContext(),
    );
    await clearCookie(challengeCookieName());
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

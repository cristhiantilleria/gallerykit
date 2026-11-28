"use server";

import { redirect } from "next/navigation";
import { setupOwner } from "@/server/services/auth";
import { runAction } from "@/web/action";
import { adminCookieName, setCookie } from "@/web/cookies";
import { requestContext } from "@/web/request";

export async function setupAction(_: unknown, form: FormData) {
  const result = await runAction(async () => {
    const session = await setupOwner(
      {
        secret: String(form.get("secret") ?? ""),
        studioName: String(form.get("studioName") ?? ""),
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
      },
      await requestContext(),
    );
    await setCookie(adminCookieName(), session.token, session.expiresAt);
  });
  if (result.ok) redirect("/admin?welcome=1");
  return result;
}

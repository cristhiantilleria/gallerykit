import Link from "next/link";
import { redirect } from "next/navigation";
import "@/ui/admin/admin.css";
import { env } from "@/server/env";
import { setupAvailable } from "@/server/services/auth";
import { DEMO_LOGIN } from "@/shared/demo";
import { getSettings } from "@/server/settings";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { currentAdmin } from "@/web/actor";
import { loginAction } from "../actions";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await currentAdmin()) redirect("/admin");
  const [settings, canSetup] = await Promise.all([getSettings(), setupAvailable()]);
  return (
    <div className="adm auth">
      <main className="auth-card panel">
        <h1>{settings.studioName}</h1>
        <p className="panel-desc">Sign in to manage your galleries.</p>
        {canSetup && (
          <div className="banner" data-tone="warning">
            This installation has no owner yet.{" "}
            <Link className="link" href="/setup">
              Set it up
            </Link>
          </div>
        )}
        {env().DEMO_MODE && (
          <div className="banner" role="note">
            Demo: sign in with {DEMO_LOGIN.email} and password {DEMO_LOGIN.password}. Changes
            aren&apos;t saved.
          </div>
        )}
        <ActionForm action={loginAction}>
          <FormMessage />
          <Field name="email" label="Email" type="email" autoComplete="username" required />
          <Field
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
          />
          <SubmitButton pendingLabel="Signing in…">Sign in</SubmitButton>
        </ActionForm>
        <p className="field-hint" style={{ marginTop: "var(--space-4)" }}>
          Forgot your password? Ask the studio owner, or run{" "}
          <span className="mono">pnpm gk:reset-password</span> on the server.
        </p>
      </main>
    </div>
  );
}

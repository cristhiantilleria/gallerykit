import Link from "next/link";
import { redirect } from "next/navigation";
import "@/ui/admin/admin.css";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { currentAdmin } from "@/web/actor";
import { challengeCookieName, getCookie } from "@/web/cookies";
import { verifySecondStepAction } from "../../actions";

export const metadata = { title: "Two-step sign-in" };

export default async function VerifyPage() {
  if (await currentAdmin()) redirect("/admin");
  if (!(await getCookie(challengeCookieName()))) redirect("/admin/login");
  return (
    <div className="adm auth">
      <main className="auth-card panel">
        <h1>Enter your code</h1>
        <p className="panel-desc">
          Open your authenticator app and enter the 6-digit code for this studio.
        </p>
        <ActionForm action={verifySecondStepAction}>
          <FormMessage />
          <Field
            name="code"
            label="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            hint="Lost your phone? Enter one of your recovery codes instead."
            required
          />
          <SubmitButton pendingLabel="Checking…">Sign in</SubmitButton>
        </ActionForm>
        <p className="field-hint" style={{ marginTop: "var(--space-4)" }}>
          <Link className="link" href="/admin/login">
            Start over
          </Link>
        </p>
      </main>
    </div>
  );
}

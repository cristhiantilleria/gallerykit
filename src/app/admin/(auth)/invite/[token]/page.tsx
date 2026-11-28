import "@/ui/admin/admin.css";
import { findInvite } from "@/server/services/auth";
import { getSettings } from "@/server/settings";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { acceptInviteAction } from "../../actions";

export const metadata = { title: "Accept invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite, settings] = await Promise.all([findInvite(token), getSettings()]);
  return (
    <div className="adm auth">
      <main className="auth-card panel">
        {invite ? (
          <>
            <h1>Join {settings.studioName}</h1>
            <p className="panel-desc">
              You&apos;re setting up access for <strong>{invite.email}</strong>.
            </p>
            <ActionForm action={acceptInviteAction}>
              <FormMessage />
              <input type="hidden" name="token" value={token} />
              <Field name="name" label="Your name" autoComplete="name" required />
              <Field
                name="password"
                label="Choose a password"
                type="password"
                autoComplete="new-password"
                hint="At least 10 characters."
                required
              />
              <SubmitButton>Accept and sign in</SubmitButton>
            </ActionForm>
          </>
        ) : (
          <>
            <h1>This invitation has expired</h1>
            <p className="panel-desc">
              It may have been used already. Ask the studio owner to send a new one.
            </p>
          </>
        )}
      </main>
    </div>
  );
}

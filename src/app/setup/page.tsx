import { notFound } from "next/navigation";
import "@/ui/admin/admin.css";
import { setupAvailable } from "@/server/services/auth";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { setupAction } from "./actions";

export const metadata = { title: "Set up GalleryKit" };

export default async function SetupPage() {
  // Setup disappears once an owner exists, or when no bootstrap secret is configured (ADR-0007).
  if (!(await setupAvailable())) notFound();
  return (
    <div className="adm auth">
      <main className="auth-card panel">
        <h1>Set up your studio</h1>
        <p className="panel-desc">
          Create the owner account. You&apos;ll need the setup secret from your installation&apos;s
          settings (GALLERYKIT_BOOTSTRAP_SECRET).
        </p>
        <ActionForm action={setupAction}>
          <FormMessage />
          <Field name="secret" label="Setup secret" type="password" autoComplete="off" required />
          <Field name="studioName" label="Studio name" placeholder="Lumen Studio" required />
          <Field name="name" label="Your name" autoComplete="name" required />
          <Field name="email" label="Email" type="email" autoComplete="email" required />
          <Field
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            hint="At least 10 characters."
            required
          />
          <SubmitButton pendingLabel="Creating…">Create owner account</SubmitButton>
        </ActionForm>
      </main>
    </div>
  );
}

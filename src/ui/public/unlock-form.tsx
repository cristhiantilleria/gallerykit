"use client";

import { useActionState } from "react";
import { unlockAction } from "@/app/g/[slug]/actions";

export function UnlockForm({
  galleryId,
  slug,
  pin,
}: {
  galleryId: string;
  slug: string;
  pin: boolean;
}) {
  const [state, action, pending] = useActionState(unlockAction.bind(null, galleryId, slug), null);
  return (
    <form className="pub-form" action={action}>
      <label className="sr-only" htmlFor="secret">
        {pin ? "PIN" : "Password"}
      </label>
      <input
        id="secret"
        name="secret"
        className="pub-input"
        type={pin ? "text" : "password"}
        inputMode={pin ? "numeric" : undefined}
        autoComplete={pin ? "one-time-code" : "current-password"}
        placeholder={pin ? "PIN" : "Password"}
        required
        autoFocus
        aria-invalid={state && !state.ok ? true : undefined}
        aria-describedby={state && !state.ok ? "unlock-err" : undefined}
      />
      <button className="pbtn pbtn-primary" type="submit" disabled={pending}>
        Open gallery
      </button>
      {state && !state.ok && (
        <p id="unlock-err" className="pub-error" role="alert" style={{ width: "100%" }}>
          {state.error}
        </p>
      )}
    </form>
  );
}

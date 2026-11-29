"use client";

import { useState, useTransition } from "react";
import {
  twoFactorBeginAction,
  twoFactorCodesAction,
  twoFactorConfirmAction,
  twoFactorDisableAction,
} from "@/app/admin/(app)/actions";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { CopyField } from "./share-dialog";

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="stack">
      <div className="banner" data-tone="warning" role="status">
        Save these recovery codes somewhere safe (a password manager is ideal). Each works once if
        you lose your phone. They won&apos;t be shown again.
      </div>
      <ul className="mono" style={{ columns: 2, margin: 0, paddingLeft: "var(--space-5)" }}>
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <CopyField value={codes.join(" ")} label="Copy all" hint="Separated by spaces." />
      <button className="btn btn-primary" type="button" onClick={onDone}>
        I&apos;ve saved them
      </button>
    </div>
  );
}

export function TwoFactorPanel({
  enabled,
  recoveryCodesLeft,
}: {
  enabled: boolean;
  recoveryCodesLeft: number;
}) {
  const [setup, setSetup] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"idle" | "disable" | "codes">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (codes) return <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />;

  if (!enabled) {
    if (!setup)
      return (
        <div className="stack">
          {error && (
            <div className="banner" data-tone="error" role="alert">
              {error}
            </div>
          )}
          <p style={{ margin: 0 }}>
            Off. Turn it on so a stolen password isn&apos;t enough to get into your clients&apos;
            galleries.
          </p>
          <button
            className="btn"
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await twoFactorBeginAction();
                if (r.ok) setSetup(r.data);
                else setError(r.error);
              })
            }
          >
            Turn on two-step sign-in
          </button>
        </div>
      );
    return (
      <div className="stack">
        <ol style={{ margin: 0, paddingLeft: "var(--space-5)" }}>
          <li>Open an authenticator app (1Password, Google Authenticator, Authy…).</li>
          <li>Scan this code, or type the key below.</li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        {/* SVG generated server-side by the qrcode library from the otpauth URI. */}
        <div
          style={{ width: 180, background: "#fff", padding: 8 }}
          aria-label="QR code for your authenticator app"
          role="img"
          dangerouslySetInnerHTML={{ __html: setup.qrSvg }}
        />
        <div>
          <div className="muted" style={{ fontSize: "var(--text-sm)" }}>
            Key
          </div>
          <div className="mono">{setup.secret}</div>
        </div>
        <ActionForm
          action={twoFactorConfirmAction}
          onSuccess={(d) => {
            setSetup(null);
            setCodes((d as { recoveryCodes: string[] }).recoveryCodes);
          }}
        >
          <FormMessage />
          <Field
            name="code"
            label="Code from the app"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
          />
          <SubmitButton>Confirm and turn on</SubmitButton>
        </ActionForm>
      </div>
    );
  }

  return (
    <div className="stack">
      <p style={{ margin: 0 }}>
        <span className="badge" data-tone="success">
          On
        </span>{" "}
        You&apos;ll enter a code from your authenticator app when you sign in. {recoveryCodesLeft}{" "}
        recovery code{recoveryCodesLeft === 1 ? "" : "s"} left.
      </p>
      {mode === "idle" && (
        <div className="row">
          <button className="btn btn-sm" type="button" onClick={() => setMode("codes")}>
            New recovery codes
          </button>
          <button
            className="btn btn-sm btn-danger"
            type="button"
            onClick={() => setMode("disable")}
          >
            Turn off
          </button>
        </div>
      )}
      {mode === "codes" && (
        <ActionForm
          action={twoFactorCodesAction}
          onSuccess={(d) => {
            setMode("idle");
            setCodes((d as { recoveryCodes: string[] }).recoveryCodes);
          }}
        >
          <FormMessage />
          <Field
            name="code"
            label="Code from your app"
            inputMode="numeric"
            autoComplete="one-time-code"
            hint="Your old recovery codes stop working."
            required
          />
          <div className="row">
            <SubmitButton variant="secondary">Make new codes</SubmitButton>
            <button className="btn btn-quiet" type="button" onClick={() => setMode("idle")}>
              Cancel
            </button>
          </div>
        </ActionForm>
      )}
      {mode === "disable" && (
        <ActionForm action={twoFactorDisableAction} onSuccess={() => setMode("idle")}>
          <FormMessage />
          <Field
            name="password"
            label="Your password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Field
            name="code"
            label="Code from your app (or a recovery code)"
            autoComplete="one-time-code"
            required
          />
          <div className="row">
            <SubmitButton variant="danger">Turn off two-step sign-in</SubmitButton>
            <button className="btn btn-quiet" type="button" onClick={() => setMode("idle")}>
              Cancel
            </button>
          </div>
        </ActionForm>
      )}
    </div>
  );
}

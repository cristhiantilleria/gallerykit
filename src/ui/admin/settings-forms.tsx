"use client";

import { useState, useTransition } from "react";
import { adminOpAction, inviteAdminAction } from "@/app/admin/(app)/actions";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { CopyField } from "./share-dialog";

type User = {
  id: string;
  email: string;
  name: string;
  role: string;
  disabledAt: Date | null;
  lastLoginAt: Date | null;
};
type Invite = { id: string; email: string; expiresAt: Date };

export function AdminList({
  users,
  invites,
  isOwner,
  selfId,
}: {
  users: User[];
  invites: Invite[];
  isOwner: boolean;
  selfId: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const op = (o: "revokeInvite" | "disable" | "enable", id: string) =>
    start(async () => {
      const r = await adminOpAction(o, id);
      setError(r.ok ? null : r.error);
    });
  return (
    <div className="stack" aria-busy={pending} style={{ marginBottom: "var(--space-4)" }}>
      {error && (
        <div className="banner" data-tone="error" role="alert">
          {error}
        </div>
      )}
      {users.map((u) => (
        <div key={u.id} className="row" style={{ justifyContent: "space-between" }}>
          <span>
            {u.name} <span className="muted">{u.email}</span>{" "}
            {u.role === "owner" && <span className="badge">Owner</span>}{" "}
            {u.disabledAt && (
              <span className="badge" data-tone="danger">
                Disabled
              </span>
            )}
          </span>
          {isOwner && u.role !== "owner" && u.id !== selfId && (
            <button
              className="link"
              type="button"
              onClick={() => op(u.disabledAt ? "enable" : "disable", u.id)}
            >
              {u.disabledAt ? "Restore access" : "Remove access"}
            </button>
          )}
        </div>
      ))}
      {invites.map((i) => (
        <div key={i.id} className="row" style={{ justifyContent: "space-between" }}>
          <span>
            {i.email} <span className="badge">Invited</span>
          </span>
          {isOwner && (
            <button className="link" type="button" onClick={() => op("revokeInvite", i.id)}>
              Cancel invitation
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function InviteForm({ emailEnabled }: { emailEnabled: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  return url ? (
    <div className="stack">
      <CopyField
        value={url}
        label="Invitation link"
        hint={
          emailEnabled
            ? "Send this to them. It works once and expires in 7 days."
            : "Email isn't set up, so send this link yourself. It works once and expires in 7 days."
        }
      />
      <button className="btn btn-sm" type="button" onClick={() => setUrl(null)}>
        Invite someone else
      </button>
    </div>
  ) : (
    <ActionForm action={inviteAdminAction} onSuccess={(d) => setUrl((d as { url: string }).url)}>
      <FormMessage />
      <Field
        name="email"
        label="Invite an assistant"
        type="email"
        placeholder="assistant@example.com"
      />
      <SubmitButton variant="secondary">Create invitation</SubmitButton>
    </ActionForm>
  );
}

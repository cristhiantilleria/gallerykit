"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import {
  createClientAction,
  createShareLinkAction,
  makePublicAction,
  shareOpAction,
} from "@/app/admin/(app)/actions";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { ConfirmDialog } from "./dialog";

export type SharingData = {
  links: {
    id: string;
    label: string;
    hasPassword: boolean;
    allowDownloads: string;
    useCount: number;
    expiresAt: Date | null;
  }[];
  clients: {
    id: string;
    clientName: string;
    clientEmail: string | null;
    status: string;
    picks: number;
    selectionLimit: number | null;
    hasPin: boolean;
  }[];
};

export function CopyField({
  value,
  label = "Link",
  hint = "This link is shown only now. If you lose it, make a new one.",
}: {
  value: string;
  label?: string;
  hint?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="field">
      <label htmlFor="copy-url">{label}</label>
      <div className="copybox">
        <input
          id="copy-url"
          className="input"
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          className="btn"
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <span className="field-hint" role="status">
        {copied ? "Copied to clipboard." : hint}
      </span>
    </div>
  );
}

type Mode = "client" | "link" | "public";

export function ShareDialog({
  galleryId,
  visibility,
  emailEnabled,
  publicUrl,
}: {
  galleryId: string;
  visibility: string;
  emailEnabled: boolean;
  publicUrl: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>("client");
  const [url, setUrl] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setUrl(null);
    setError(null);
    ref.current?.showModal();
  };
  const onCreated = (data: unknown) => setUrl((data as { url: string }).url);

  return (
    <>
      <button className="btn btn-primary" type="button" onClick={open}>
        Share
      </button>
      <dialog ref={ref} className="dialog" aria-labelledby="share-title">
        <div className="dialog-body">
          <div className="dialog-head">
            <h2 id="share-title">Share this gallery</h2>
            <button
              className="btn btn-quiet btn-sm"
              type="button"
              onClick={() => ref.current?.close()}
            >
              Close
            </button>
          </div>

          {url ? (
            <>
              <CopyField value={url} />
              <div className="row">
                <button className="btn" type="button" onClick={() => setUrl(null)}>
                  Share another way
                </button>
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => ref.current?.close()}
                >
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="muted" style={{ marginBottom: "var(--space-2)" }}>
                  Who should see these photos?
                </legend>
                <label className="choice">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === "client"}
                    onChange={() => setMode("client")}
                  />
                  <span>
                    <span className="choice-title">A client who picks favorites</span>
                    <br />
                    <span className="choice-desc">
                      They get a personal link to heart photos and send you their picks.
                    </span>
                  </span>
                </label>
                <label className="choice">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === "link"}
                    onChange={() => setMode("link")}
                    disabled={visibility === "private"}
                  />
                  <span>
                    <span className="choice-title">Anyone with the link</span>
                    <br />
                    <span className="choice-desc">
                      {visibility === "private"
                        ? "Not available: this gallery is only for named clients."
                        : "Family and guests can look. Add a password if you like."}
                    </span>
                  </span>
                </label>
                <label className="choice">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === "public"}
                    onChange={() => setMode("public")}
                  />
                  <span>
                    <span className="choice-title">Everyone</span>
                    <br />
                    <span className="choice-desc">
                      A public page, good for portfolio work. Search engines aren&apos;t invited in.
                    </span>
                  </span>
                </label>
              </fieldset>

              {mode === "client" && (
                <ActionForm action={createClientAction.bind(null, galleryId)} onSuccess={onCreated}>
                  <FormMessage />
                  <Field name="clientName" label="Client name" placeholder="Anna Smith" required />
                  <Field
                    name="clientEmail"
                    label="Email (optional)"
                    type="email"
                    placeholder="anna@example.com"
                  />
                  {emailEnabled && (
                    <label className="check">
                      <input type="checkbox" name="sendEmail" defaultChecked /> Email the link to
                      them
                    </label>
                  )}
                  <details>
                    <summary className="link" style={{ textDecoration: "none" }}>
                      More options
                    </summary>
                    <div className="form" style={{ marginTop: "var(--space-3)" }}>
                      <Field
                        name="downloadPolicy"
                        label="Downloads"
                        defaultValue="web"
                        options={[
                          { value: "none", label: "No downloads" },
                          { value: "web", label: "Web size" },
                          { value: "original", label: "Full resolution" },
                        ]}
                      />
                      <Field
                        name="selectionLimit"
                        label="How many can they pick? (optional)"
                        type="number"
                        inputMode="numeric"
                        placeholder="50"
                      />
                      <Field
                        name="pin"
                        label="PIN (optional)"
                        inputMode="numeric"
                        hint="4–8 digits they'll enter to open the gallery."
                      />
                      <Field name="expiresAt" label="Stops working after (optional)" type="date" />
                      <label className="check">
                        <input type="checkbox" name="canComment" defaultChecked /> Let them leave
                        comments
                      </label>
                    </div>
                  </details>
                  <SubmitButton pendingLabel="Creating link…">Create client link</SubmitButton>
                </ActionForm>
              )}

              {mode === "link" && (
                <ActionForm
                  action={createShareLinkAction.bind(null, galleryId)}
                  onSuccess={onCreated}
                >
                  <FormMessage />
                  <Field
                    name="label"
                    label="Name for this link (only you see it)"
                    placeholder="Guests"
                  />
                  <Field
                    name="password"
                    label="Password (optional)"
                    type="text"
                    autoComplete="off"
                  />
                  <label className="check">
                    <input type="checkbox" name="allowDownloads" value="web" /> Allow web-size
                    downloads
                  </label>
                  <Field name="expiresAt" label="Stops working after (optional)" type="date" />
                  <SubmitButton pendingLabel="Creating link…">Create link</SubmitButton>
                </ActionForm>
              )}

              {mode === "public" &&
                (visibility === "public" ? (
                  <CopyField
                    value={publicUrl}
                    label="Public address"
                    hint="Anyone with this address can see the gallery."
                  />
                ) : (
                  <div className="stack">
                    {error && (
                      <div className="banner" data-tone="error" role="alert">
                        {error}
                      </div>
                    )}
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await makePublicAction(galleryId);
                          if (r.ok) setUrl(r.data.url);
                          else setError(r.error);
                        })
                      }
                    >
                      Make public
                    </button>
                  </div>
                ))}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

/** Existing links and clients, with turn off / new link / reopen controls. */
export function SharingList({ galleryId, sharing }: { galleryId: string; sharing: SharingData }) {
  const [pending, start] = useTransition();
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ text: string; run: () => void } | null>(null);
  const op = (
    kind: "link" | "client",
    action: "revoke" | "rotate" | "reopen",
    id: string,
    confirmText?: string,
  ) => {
    const go = () =>
      start(async () => {
        const r = await shareOpAction(galleryId, kind, action, id);
        if (!r.ok) setError(r.error);
        else if (r.data.url) setNewUrl(r.data.url);
      });
    if (confirmText) setConfirm({ text: confirmText, run: go });
    else go();
  };
  if (!sharing.links.length && !sharing.clients.length)
    return <p className="muted">Not shared yet. Press Share when you&apos;re ready.</p>;
  return (
    <div className="stack" aria-busy={pending}>
      <ConfirmDialog
        open={confirm !== null}
        title="Are you sure?"
        body={<p style={{ margin: 0 }}>{confirm?.text}</p>}
        confirmLabel="Yes, continue"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          confirm?.run();
          setConfirm(null);
        }}
      />
      {error && (
        <div className="banner" data-tone="error" role="alert">
          {error}
        </div>
      )}
      {newUrl && <CopyField value={newUrl} label="New link" />}
      {sharing.clients.map((c) => (
        <div key={c.id} className="stack" style={{ gap: "var(--space-1)" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <Link className="link" href={`/admin/galleries/${galleryId}/clients/${c.id}`}>
              {c.clientName}
            </Link>
            <span className="badge" data-tone={c.status === "submitted" ? "success" : undefined}>
              {c.status === "submitted"
                ? `Sent ${c.picks} picks`
                : c.status === "invited"
                  ? "Not opened yet"
                  : `${c.picks}${c.selectionLimit ? ` of ${c.selectionLimit}` : ""} picked`}
            </span>
          </div>
          <div className="row">
            {c.status === "submitted" && (
              <button className="link" type="button" onClick={() => op("client", "reopen", c.id)}>
                Let them change picks
              </button>
            )}
            <button
              className="link"
              type="button"
              onClick={() =>
                op(
                  "client",
                  "rotate",
                  c.id,
                  "Make a new link? The old one will stop working. Their picks are kept.",
                )
              }
            >
              New link
            </button>
            <button
              className="link"
              type="button"
              onClick={() => op("client", "revoke", c.id, `Turn off ${c.clientName}'s access?`)}
            >
              Turn off
            </button>
          </div>
        </div>
      ))}
      {sharing.links.map((l) => (
        <div key={l.id} className="stack" style={{ gap: "var(--space-1)" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span>{l.label}</span>
            <span className="muted">
              {l.useCount} visit{l.useCount === 1 ? "" : "s"}
              {l.hasPassword ? " · password" : ""}
            </span>
          </div>
          <div className="row">
            <button
              className="link"
              type="button"
              onClick={() =>
                op("link", "rotate", l.id, "Make a new link? The old one will stop working.")
              }
            >
              New link
            </button>
            <button
              className="link"
              type="button"
              onClick={() =>
                op("link", "revoke", l.id, "Turn off this link? Anyone using it loses access.")
              }
            >
              Turn off
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

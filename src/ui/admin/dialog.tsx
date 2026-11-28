"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Accessible modal built on <dialog>: focus is moved inside on open, Esc closes, and focus
 * returns to the opener on close (browser behaviour for showModal()).
 */
export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal() focuses the first button (Close); put the cursor in the first field instead.
      d.querySelector<HTMLElement>(
        ".dialog-body form input, .dialog-body form textarea, .dialog-body form select",
      )?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={id} onClose={onClose}>
      <div className="dialog-body">
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button className="btn btn-quiet btn-sm" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}

/** Ask for a single line of text (name a section, rename it). */
export function TextDialog({
  open,
  title,
  label,
  initial = "",
  confirmLabel,
  onConfirm,
  onClose,
  extra,
}: {
  open: boolean;
  title: string;
  label: string;
  initial?: string;
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
  extra?: ReactNode;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!value.trim()) return setError(`Enter a ${label.toLowerCase()}.`);
          onConfirm(value.trim());
        }}
      >
        <div className="field">
          <label htmlFor="text-dialog-input">{label}</label>
          <input
            id="text-dialog-input"
            className="input"
            value={value}
            autoFocus
            maxLength={120}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "text-dialog-error" : undefined}
          />
          {error && (
            <span className="field-error" id="text-dialog-error">
              {error}
            </span>
          )}
        </div>
        <div className="row">
          <button className="btn btn-primary" type="submit">
            {confirmLabel}
          </button>
          {extra}
        </div>
      </form>
    </Modal>
  );
}

/**
 * Confirm a destructive action. With `typeToConfirm`, the button only works once the exact
 * text is typed (used for deleting a whole gallery).
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  typeToConfirm,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  typeToConfirm?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const ready = !typeToConfirm || typed.trim() === typeToConfirm;
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onConfirm();
        }}
      >
        <div>{body}</div>
        {typeToConfirm && (
          <div className="field">
            <label htmlFor="confirm-dialog-input">
              Type <strong>{typeToConfirm}</strong> to confirm
            </label>
            <input
              id="confirm-dialog-input"
              className="input"
              value={typed}
              autoFocus
              autoComplete="off"
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
        <div className="row">
          <button className="btn btn-danger" type="submit" aria-disabled={!ready} disabled={!ready}>
            {confirmLabel}
          </button>
          <button className="btn btn-quiet" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

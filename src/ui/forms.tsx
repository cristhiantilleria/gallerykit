"use client";

import {
  createContext,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

export type FormResult =
  | { ok: true; data?: unknown; message?: string }
  | { ok: false; error: string; fields?: Record<string, string> }
  | null;
type Action = (prev: FormResult, data: FormData) => Promise<FormResult>;

const Ctx = createContext<FormResult>(null);
const PendingCtx = createContext(false);

/** A form bound to a server action, with inline field errors and a status message. */
export function ActionForm({
  action,
  children,
  className = "form",
  onSuccess,
  resetOnSuccess,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  onSuccess?: (data: unknown) => void;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      onSuccess?.(state.data);
      if (resetOnSuccess) ref.current?.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only when a new result arrives
  }, [state]);
  return (
    <Ctx.Provider value={state}>
      <PendingCtx.Provider value={pending}>
        <form
          ref={ref}
          className={className}
          noValidate
          aria-busy={pending}
          onSubmit={(e) => {
            // Submitting manually (instead of <form action>) keeps what the person typed when
            // the server returns an error; React would otherwise reset the form.
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => formAction(data));
          }}
        >
          {children}
        </form>
      </PendingCtx.Provider>
    </Ctx.Provider>
  );
}

export function FormMessage() {
  const state = useContext(Ctx);
  if (!state) return null;
  if (state.ok && !state.message) return null;
  return (
    <div
      className="banner"
      data-tone={state.ok ? "success" : "error"}
      role={state.ok ? "status" : "alert"}
    >
      {state.ok ? state.message : state.error}
    </div>
  );
}

type FieldProps = {
  name: string;
  label: string;
  hint?: string;
  type?: string;
  defaultValue?: string | number | null;
  required?: boolean;
  autoComplete?: string;
  placeholder?: string;
  multiline?: boolean;
  options?: { value: string; label: string }[];
  inputMode?: "numeric" | "email" | "url" | "text";
  maxLength?: number;
};

export function Field({
  name,
  label,
  hint,
  type = "text",
  defaultValue,
  required,
  autoComplete,
  placeholder,
  multiline,
  options,
  inputMode,
  maxLength,
}: FieldProps) {
  const state = useContext(Ctx);
  const error = state && !state.ok ? state.fields?.[name] : undefined;
  const id = `f-${name}`;
  const describedBy =
    [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    name,
    required,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    defaultValue: defaultValue ?? undefined,
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {options ? (
        <select className="select" {...common}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : multiline ? (
        <textarea
          className="textarea"
          {...common}
          placeholder={placeholder}
          maxLength={maxLength}
        />
      ) : (
        <input
          className="input"
          type={type}
          autoComplete={autoComplete}
          placeholder={placeholder}
          inputMode={inputMode}
          maxLength={maxLength}
          {...common}
        />
      )}
      {hint && (
        <span className="field-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="field-error" id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  pendingLabel,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  pendingLabel?: string;
}) {
  const pending = useContext(PendingCtx);
  return (
    <button
      type="submit"
      className={`btn ${variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : ""}`}
      disabled={pending}
      aria-disabled={pending}
    >
      {pending ? (pendingLabel ?? "Working…") : children}
    </button>
  );
}

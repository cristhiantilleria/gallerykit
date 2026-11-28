"use client";

import { useState } from "react";

/** Accepts a pasted gallery link and navigates to it, only if it points at this site. */
export function LinkPaste() {
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="pub-form"
      onSubmit={(e) => {
        e.preventDefault();
        const raw = String(new FormData(e.currentTarget).get("link") ?? "").trim();
        try {
          const url = new URL(raw, window.location.origin);
          if (url.origin !== window.location.origin || !/^\/(s|p|g)\//.test(url.pathname))
            throw new Error();
          window.location.href = url.pathname;
        } catch {
          setError("That doesn't look like a gallery link from this site.");
        }
      }}
    >
      <label className="sr-only" htmlFor="link">
        Gallery link
      </label>
      <input
        id="link"
        name="link"
        className="pub-input"
        placeholder="Paste your gallery link"
        autoComplete="off"
      />
      <button className="pbtn pbtn-primary" type="submit">
        Open
      </button>
      {error && (
        <p className="pub-error" role="alert" style={{ width: "100%" }}>
          {error}
        </p>
      )}
    </form>
  );
}

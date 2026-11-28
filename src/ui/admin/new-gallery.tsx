"use client";

import { useRef } from "react";
import { createGalleryAction } from "@/app/admin/(app)/actions";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";

export function NewGalleryButton() {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className="btn btn-primary" type="button" onClick={() => ref.current?.showModal()}>
        New gallery
      </button>
      <dialog ref={ref} className="dialog" aria-labelledby="new-gallery-title">
        <div className="dialog-body">
          <div className="dialog-head">
            <h2 id="new-gallery-title">New gallery</h2>
            <button
              className="btn btn-quiet btn-sm"
              type="button"
              onClick={() => ref.current?.close()}
            >
              Close
            </button>
          </div>
          <ActionForm action={createGalleryAction}>
            <FormMessage />
            <Field name="title" label="Name" placeholder="Anna & Sam's wedding" required />
            <Field name="eventDate" label="Date (optional)" placeholder="June 14, 2026" />
            <SubmitButton pendingLabel="Creating…">Create gallery</SubmitButton>
          </ActionForm>
        </div>
      </dialog>
    </>
  );
}

"use client";

import { useTransition } from "react";
import { productActiveAction } from "@/app/admin/(app)/actions";

export function ProductToggle({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      className="link"
      type="button"
      disabled={pending}
      onClick={() => start(async () => void (await productActiveAction(id, !active)))}
    >
      {active ? "Stop selling" : "Sell again"}
    </button>
  );
}

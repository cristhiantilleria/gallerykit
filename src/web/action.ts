import "server-only";
import { AppError } from "@/server/errors";

export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fields?: Record<string, string> };

/** Runs a server action body, turning service errors into form-friendly results. */
export async function runAction<T>(
  fn: () => Promise<T>,
  message?: string,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn(), message };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message, fields: err.details };
    // Rethrow framework control flow (redirect/notFound) and log the rest without leaking details.
    if (err && typeof err === "object" && "digest" in err) throw err;
    console.error(err);
    return {
      ok: false,
      error: "Something went wrong. Try again, and check the System page if it keeps happening.",
    };
  }
}

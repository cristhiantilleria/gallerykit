import "server-only";
import { AppError } from "@/server/errors";
import { currentAdmin } from "./actor";
import { assertSameOrigin } from "./request";

/** Admin JSON endpoints: same-origin + signed-in admin required. */
export async function adminRequest(request: Request) {
  assertSameOrigin(request);
  const admin = await currentAdmin();
  if (!admin) throw new AppError("unauthenticated", "Your session ended. Sign in again.");
  return admin;
}

/**
 * Recovery when nobody can sign in:
 *   pnpm gk:reset-password owner@example.com
 * Prompts for a new password, signs out all sessions for that admin.
 */
import { createInterface } from "node:readline/promises";
import { closeDb } from "../src/server/db";
import { resetPasswordFromCli } from "../src/server/services/auth";

const email = process.argv[2];
if (!email) {
  console.error("Usage: pnpm gk:reset-password <email>");
  process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stdout });
const password =
  process.env.GK_NEW_PASSWORD ?? (await rl.question("New password (at least 10 characters): "));
rl.close();
try {
  await resetPasswordFromCli(email, password);
  console.log(`Password reset for ${email}. All their sessions were signed out.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await closeDb();
}

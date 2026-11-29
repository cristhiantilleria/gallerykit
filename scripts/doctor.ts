/**
 * Checks this installation's configuration and every integration, from the server's terminal:
 *   pnpm gk:doctor
 * Prints no secrets. Exit code 1 when something needs fixing.
 */
import { closeDb } from "../src/server/db";
import { env, EnvError } from "../src/server/env";
import { runChecks } from "../src/server/services/health";

const icon = { ok: "✓", warning: "!", error: "✗", off: "–" } as const;

try {
  env();
} catch (err) {
  if (err instanceof EnvError) {
    console.log("✗ Configuration\n" + err.issues.map((i) => `    ${i}`).join("\n"));
    process.exit(1);
  }
  throw err;
}

let failed = false;
try {
  const checks = await runChecks({ deep: true });
  for (const c of checks) {
    if (c.status === "error") failed = true;
    console.log(`${icon[c.status]} ${c.label.padEnd(20)} ${c.detail}`);
    if (c.fix && c.status !== "ok") console.log(`  ${" ".repeat(20)} → ${c.fix}`);
  }
  console.log(failed ? "\nSomething needs fixing (✗ above)." : "\nAll required checks passed.");
} catch (err) {
  console.log(`✗ Checks couldn't run: ${err instanceof Error ? err.message : err}`);
  failed = true;
} finally {
  await closeDb();
}
process.exit(failed ? 1 : 0);

import "server-only";
import { eq } from "drizzle-orm";
import { db, t } from "./db";
import type { ModuleFlags } from "./db/schema";
import { AppError } from "./errors";
import { env } from "./env";

export type Settings = typeof t.settings.$inferSelect;

/** The singleton settings row; created on first read. */
export async function getSettings(): Promise<Settings> {
  const rows = await db().select().from(t.settings).where(eq(t.settings.id, 1));
  if (rows[0]) return rows[0];
  await db().insert(t.settings).values({ id: 1 }).onConflictDoNothing();
  const [row] = await db().select().from(t.settings).where(eq(t.settings.id, 1));
  return row!;
}

export type ModuleName = keyof ModuleFlags;

export function stripeConfigured(): boolean {
  const e = env();
  return Boolean(e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET);
}

/** Effective module availability: the owner's toggle, plus integration prerequisites. */
export async function enabledModules(): Promise<ModuleFlags> {
  const s = await getSettings();
  return { ...s.modules, commerce: s.modules.commerce && stripeConfigured() };
}

export async function isModuleEnabled(name: ModuleName): Promise<boolean> {
  return (await enabledModules())[name];
}

/** Server-side module enforcement (ADR-0014). Every service of an optional module calls this. */
export async function assertModuleEnabled(name: ModuleName): Promise<void> {
  if (!(await isModuleEnabled(name))) {
    throw new AppError("module_disabled", `The ${name} module is turned off.`);
  }
}

export function assertNotDemo() {
  if (env().DEMO_MODE) {
    throw new AppError("demo_mode", "This is a read-only demo. Changes aren't saved.");
  }
}

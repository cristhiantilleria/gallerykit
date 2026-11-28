import "server-only";
import { notFound } from "next/navigation";
import { isModuleEnabled, type ModuleName } from "@/server/settings";

/** Presentation-level module enforcement (ADR-0014): disabled modules' pages are 404. */
export async function requireModulePage(name: ModuleName) {
  if (!(await isModuleEnabled(name))) notFound();
}

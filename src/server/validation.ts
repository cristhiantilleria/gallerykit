import type { z } from "zod";
import { invalid } from "./errors";

/**
 * Services validate their own input (defence in depth, and ready for a future API).
 * Field errors are returned as `details` for forms.
 */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const details: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "_";
    details[key] ??= issue.message;
  }
  throw invalid(Object.values(details)[0] ?? "Check the highlighted fields.", details);
}

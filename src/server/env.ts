import "server-only";
import { z } from "zod";
import pkg from "../../package.json";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url({ error: "is required: the public URL, e.g. https://gallery.example.com" }),
  DATABASE_URL: z.string({ error: "is required" }).min(1, "is required"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  SESSION_SECRET: z
    .string({ error: "is required (openssl rand -hex 32)" })
    .min(32, "must be at least 32 characters (openssl rand -hex 32)"),
  GALLERYKIT_BOOTSTRAP_SECRET: z.string().min(16).optional(),

  STORAGE_DRIVER: z.enum(["s3", "local"]).default("s3"),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: bool,
  LOCAL_STORAGE_DIR: z.string().default(".data/storage"),

  STRIPE_SECRET_KEY: z.string().startsWith("sk_").optional(),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),

  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().optional(),

  JOB_RUNNER_MODE: z.enum(["worker", "embedded", "tick"]).default("worker"),
  JOB_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  CRON_SECRET: z.string().min(16).optional(),

  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(2048).default(100),
  DEMO_MODE: bool,
});

/** Requirements that depend on other settings. Checked even when other fields are invalid. */
function conditionalIssues(src: Record<string, string | undefined>): string[] {
  const issues: string[] = [];
  const driver = src.STORAGE_DRIVER || "s3";
  const demo = src.DEMO_MODE === "true" || src.DEMO_MODE === "1";
  if (driver === "s3") {
    for (const key of ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
      if (!src[key]) issues.push(`${key} is required when STORAGE_DRIVER=s3`);
    }
  }
  if (driver === "local" && src.NODE_ENV === "production" && !demo) {
    issues.push(
      "STORAGE_DRIVER local storage is for development and demos only; use s3 in production",
    );
  }
  if (src.JOB_RUNNER_MODE === "tick" && !src.CRON_SECRET)
    issues.push("CRON_SECRET is required when JOB_RUNNER_MODE=tick");
  return issues;
}

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(
      `GalleryKit configuration is invalid:\n${issues.map((i) => `  - ${i}`).join("\n")}\nSee .env.example and docs/INSTALL.md.`,
    );
    this.name = "EnvError";
  }
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  const issues = [
    ...(result.success
      ? []
      : result.error.issues.map((i) => `${i.path.join(".") || "(env)"} ${i.message}`)),
    ...conditionalIssues(source),
  ];
  if (issues.length || !result.success) throw new EnvError(issues);
  return result.data;
}

/** Validated server environment. Parsed lazily so `next build` does not need runtime secrets. */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

let testSource: Record<string, string | undefined> = {};

/** For tests only. Successive calls layer on top of each other. */
export function setEnvForTests(values: Partial<Record<keyof Env, string>>) {
  testSource = { ...process.env, ...testSource, ...values };
  cached = parseEnv(testSource);
}

export function isSecureOrigin(): boolean {
  return env().APP_URL.startsWith("https://");
}

/** Release version: set in release images (GALLERYKIT_VERSION), otherwise package.json. */
export const APP_VERSION = process.env.GALLERYKIT_VERSION || pkg.version;

import { describe, expect, it } from "vitest";
import { EnvError, parseEnv } from "@/server/env";

describe("environment validation", () => {
  it("names every missing or invalid variable", () => {
    try {
      parseEnv({ APP_URL: "not a url", SESSION_SECRET: "short" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      const msg = (err as Error).message;
      for (const key of [
        "APP_URL",
        "DATABASE_URL",
        "SESSION_SECRET",
        "S3_BUCKET",
        "S3_ACCESS_KEY_ID",
      ])
        expect(msg).toContain(key);
    }
  });
  it("refuses local storage in production unless in demo mode", () => {
    const base = {
      APP_URL: "https://g.example.com",
      DATABASE_URL: "postgres://x",
      SESSION_SECRET: "x".repeat(32),
      STORAGE_DRIVER: "local",
      NODE_ENV: "production",
    };
    expect(() => parseEnv(base)).toThrow(/STORAGE_DRIVER/);
    expect(parseEnv({ ...base, DEMO_MODE: "true" }).DEMO_MODE).toBe(true);
  });
  it("requires a cron secret in tick mode", () => {
    expect(() =>
      parseEnv({
        APP_URL: "https://g.example.com",
        DATABASE_URL: "postgres://x",
        SESSION_SECRET: "x".repeat(32),
        STORAGE_DRIVER: "local",
        JOB_RUNNER_MODE: "tick",
      }),
    ).toThrow(/CRON_SECRET/);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setStorageForTests, type Storage } from "@/integrations/storage";
import type { CorsRule } from "@/integrations/storage/types";
import { setEnvForTests } from "@/server/env";
import { corsCheck } from "@/server/services/health";

function fakeBucket(rules: CorsRule[] | null) {
  setStorageForTests({ driver: "s3", corsRules: async () => rules } as unknown as Storage);
}

beforeAll(() => {
  setEnvForTests({
    STORAGE_DRIVER: "s3",
    S3_BUCKET: "b",
    S3_ACCESS_KEY_ID: "k",
    S3_SECRET_ACCESS_KEY: "s",
    APP_URL: "https://gallery.example.com",
  });
});
afterAll(() => setStorageForTests(undefined));

describe("bucket CORS check", () => {
  it("passes when the app origin may PUT and GET and ETag is exposed", async () => {
    fakeBucket([
      {
        origins: ["https://gallery.example.com"],
        methods: ["GET", "PUT"],
        exposeHeaders: ["etag"],
      },
    ]);
    expect((await corsCheck()).status).toBe("ok");
  });
  it("fails when no rule is set, or the origin is wrong", async () => {
    fakeBucket([]);
    expect((await corsCheck()).status).toBe("error");
    fakeBucket([
      { origins: ["http://localhost:3000"], methods: ["GET", "PUT"], exposeHeaders: ["etag"] },
    ]);
    expect((await corsCheck()).detail).toContain("https://gallery.example.com");
  });
  it("fails when ETag isn't exposed (uploads would break at the last step)", async () => {
    fakeBucket([{ origins: ["*"], methods: ["GET", "PUT"], exposeHeaders: [] }]);
    expect((await corsCheck()).detail).toMatch(/ETag/);
  });
  it("warns when the rules can't be read", async () => {
    fakeBucket(null);
    expect((await corsCheck()).status).toBe("warning");
  });
});

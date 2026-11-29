import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, t } from "@/server/db";
import { base32Decode, base32Encode, counterAt, hotp, verifyTotp } from "@/server/auth/totp";
import { open, seal } from "@/server/auth/secretbox";
import { adminFromSessionToken, login } from "@/server/services/auth";
import {
  beginTwoFactor,
  completeSecondStep,
  confirmTwoFactor,
  disableTwoFactor,
  regenerateRecoveryCodes,
  twoFactorStatus,
} from "@/server/services/two-factor";
import type { Actor } from "@/server/policy";
import { ctx, makeOwner } from "../support/factories";

const PASSWORD = "correct horse battery";
const codeFor = (secret: string, offsetSteps = 0) =>
  hotp(base32Decode(secret), counterAt(Date.now()) + offsetSteps);

describe("TOTP primitives", () => {
  it("matches the RFC 6238 SHA-1 test vector", () => {
    const secret = Buffer.from("12345678901234567890");
    expect(hotp(secret, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(hotp(secret, Math.floor(1111111109 / 30), 8)).toBe("07081804");
  });
  it("round-trips base32 and accepts ±1 step of clock drift only", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
    const now = Date.now();
    expect(verifyTotp(secret, codeFor(secret, -1), null, now)).not.toBeNull();
    expect(verifyTotp(secret, codeFor(secret, 3), null, now)).toBeNull();
  });
  it("refuses a code that was already used (replay)", () => {
    const secret = base32Encode(Buffer.from("abcdefghijabcdefghij"));
    const used = verifyTotp(secret, codeFor(secret), null)!;
    expect(verifyTotp(secret, codeFor(secret), used)).toBeNull();
  });
  it("seals secrets so a database dump doesn't reveal them", () => {
    const sealed = seal("JBSWY3DPEHPK3PXP");
    expect(sealed).not.toContain("JBSWY3DPEHPK3PXP");
    expect(open(sealed)).toBe("JBSWY3DPEHPK3PXP");
    expect(open(sealed.slice(0, -2) + "xx")).toBeNull();
  });
});

describe("two-step sign-in", () => {
  let owner: Extract<Actor, { kind: "admin" }>;
  let secret: string;
  let recovery: string[];

  beforeAll(async () => {
    owner = await makeOwner();
  });
  // These tests sign in more often than the login rate limit allows; that limit has its own test.
  beforeEach(async () => {
    await db().delete(t.rateLimits);
  });

  it("turns on only after a correct code from the app", async () => {
    secret = (await beginTwoFactor(owner)).secret.replace(/\s/g, "");
    await expect(confirmTwoFactor(owner, "000000")).rejects.toMatchObject({ code: "validation" });
    recovery = (await confirmTwoFactor(owner, codeFor(secret))).recoveryCodes;
    expect(recovery).toHaveLength(10);
    expect(await twoFactorStatus(owner)).toMatchObject({ enabled: true, recoveryCodesLeft: 10 });
  });

  it("a password alone no longer signs in", async () => {
    const outcome = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    expect(outcome.token).toBeUndefined();
    expect(outcome.secondStep?.token).toBeTruthy();
    await expect(
      completeSecondStep(outcome.secondStep!.token, "123456", ctx),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("a recovery code works exactly once", async () => {
    const first = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    const session = await completeSecondStep(
      first.secondStep!.token,
      recovery[0]!.toUpperCase(),
      ctx,
    );
    expect((await adminFromSessionToken(session.token))?.userId).toBe(owner.userId);
    const second = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    await expect(
      completeSecondStep(second.secondStep!.token, recovery[0]!, ctx),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("a challenge can't be reused and expires after too many wrong codes", async () => {
    const outcome = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    await completeSecondStep(outcome.secondStep!.token, recovery[1]!, ctx);
    await expect(
      completeSecondStep(outcome.secondStep!.token, recovery[2]!, ctx),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    const again = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    for (let i = 0; i < 5; i++)
      await completeSecondStep(again.secondStep!.token, "000000", ctx).catch(() => {});
    await expect(
      completeSecondStep(again.secondStep!.token, recovery[3]!, ctx),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("new recovery codes replace the old ones", async () => {
    const fresh = (await regenerateRecoveryCodes(owner, recovery[4]!)).recoveryCodes;
    const outcome = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    await expect(
      completeSecondStep(outcome.secondStep!.token, recovery[5]!, ctx),
    ).rejects.toMatchObject({ code: "validation" });
    await completeSecondStep(outcome.secondStep!.token, fresh[0]!, ctx);
    recovery = fresh;
  });

  it("turning it off needs the password and a code", async () => {
    await expect(
      disableTwoFactor(owner, { password: "wrong password", code: recovery[1]! }),
    ).rejects.toMatchObject({ code: "validation" });
    await disableTwoFactor(owner, { password: PASSWORD, code: recovery[1]! });
    const outcome = await login({ email: "owner@example.com", password: PASSWORD }, ctx);
    expect(outcome.token).toBeTruthy();
  });
});

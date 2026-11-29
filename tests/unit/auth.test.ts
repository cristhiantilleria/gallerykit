import { describe, expect, it } from "vitest";
import {
  adminFromSessionToken,
  login,
  logout,
  setupAvailable,
  setupOwner,
  inviteAdmin,
  changePassword,
} from "@/server/services/auth";
import { db, t } from "@/server/db";
import { hashToken } from "@/server/crypto";
import { eq } from "drizzle-orm";
import { ctx, makeAdmin, makeOwner } from "../support/factories";

describe("first-run setup and admin auth", () => {
  it("rejects a wrong bootstrap secret", async () => {
    expect(await setupAvailable()).toBe(true);
    await expect(
      setupOwner(
        {
          secret: "nope",
          studioName: "S",
          name: "N",
          email: "x@example.com",
          password: "long enough pw",
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("rate-limits setup attempts per IP", async () => {
    const ip = { ip: "10.9.9.9", userAgent: null };
    for (let i = 0; i < 5; i++) {
      await setupOwner(
        {
          secret: "wrong",
          studioName: "S",
          name: "N",
          email: "x@example.com",
          password: "long enough pw",
        },
        ip,
      ).catch(() => {});
    }
    await expect(
      setupOwner(
        {
          secret: "bootstrap-secret-123",
          studioName: "S",
          name: "N",
          email: "x@example.com",
          password: "long enough pw",
        },
        ip,
      ),
    ).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("creates exactly one owner even when setup runs concurrently, then closes", async () => {
    const attempt = (i: number) =>
      setupOwner(
        {
          secret: "bootstrap-secret-123",
          studioName: "Lumen",
          name: "O",
          email: `o${i}@example.com`,
          password: "correct horse battery",
        },
        { ip: `172.16.0.${i}`, userAgent: null },
      );
    const results = await Promise.allSettled([attempt(1), attempt(2), attempt(3)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await setupAvailable()).toBe(false);
    const owners = await db().select().from(t.adminUsers).where(eq(t.adminUsers.role, "owner"));
    expect(owners).toHaveLength(1);
    await expect(makeOwner()).rejects.toMatchObject({ code: "not_found" });
  });

  it("logs in, stores only the token hash, and logs out server-side", async () => {
    const [owner] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.role, "owner"));
    const session = await login(
      { email: owner!.email.toUpperCase(), password: "correct horse battery" },
      ctx,
    );
    const stored = await db()
      .select()
      .from(t.adminSessions)
      .where(eq(t.adminSessions.tokenHash, hashToken(session.token!)));
    expect(stored).toHaveLength(1);
    const raw = await db().select().from(t.adminSessions);
    expect(JSON.stringify(raw)).not.toContain(session.token!);
    expect((await adminFromSessionToken(session.token))?.role).toBe("owner");
    await logout(session.token);
    expect(await adminFromSessionToken(session.token)).toBeNull();
  });

  it("gives the same error for unknown email and wrong password", async () => {
    const a = await login(
      { email: "nobody@example.com", password: "whatever" },
      { ip: "1.1.1.1", userAgent: null },
    ).catch((e) => e.message);
    const [owner] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.role, "owner"));
    const b = await login(
      { email: owner!.email, password: "wrong password" },
      { ip: "1.1.1.2", userAgent: null },
    ).catch((e) => e.message);
    expect(a).toBe(b);
  });

  it("only the owner can invite admins; admins cannot", async () => {
    const [ownerRow] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.role, "owner"));
    const s = await login(
      { email: ownerRow!.email, password: "correct horse battery" },
      { ip: "2.2.2.2", userAgent: null },
    );
    const owner = (await adminFromSessionToken(s.token))!;
    const staff = await makeAdmin(owner);
    expect(staff.role).toBe("admin");
    await expect(
      inviteAdmin(staff, { email: "z@example.com", role: "admin" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      inviteAdmin({ kind: "anonymous" }, { email: "z@example.com", role: "admin" }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("changing password revokes other sessions", async () => {
    const [ownerRow] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.role, "owner"));
    const a = await login(
      { email: ownerRow!.email, password: "correct horse battery" },
      { ip: "3.3.3.3", userAgent: null },
    );
    const b = await login(
      { email: ownerRow!.email, password: "correct horse battery" },
      { ip: "3.3.3.4", userAgent: null },
    );
    const actor = (await adminFromSessionToken(a.token))!;
    const fresh = await changePassword(
      actor,
      { current: "correct horse battery", next: "a brand new password" },
      ctx,
    );
    expect(await adminFromSessionToken(b.token)).toBeNull();
    expect(await adminFromSessionToken(fresh.token)).not.toBeNull();
  });
});

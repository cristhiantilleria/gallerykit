import {
  setupOwner,
  inviteAdmin,
  acceptInvite,
  adminFromSessionToken,
} from "@/server/services/auth";
import type { Actor } from "@/server/policy";

export const ctx = { ip: "203.0.113.9", userAgent: "vitest" };
let counter = 0;

export async function makeOwner(): Promise<Extract<Actor, { kind: "admin" }>> {
  const s = await setupOwner(
    {
      secret: "bootstrap-secret-123",
      studioName: "Lumen Studio",
      name: "Olivia Owner",
      email: "owner@example.com",
      password: "correct horse battery",
    },
    { ...ctx, ip: `198.51.100.${++counter}` },
  );
  return (await adminFromSessionToken(s.token))!;
}

export async function makeAdmin(owner: Actor): Promise<Extract<Actor, { kind: "admin" }>> {
  const n = ++counter;
  const { token } = await inviteAdmin(owner, { email: `staff${n}@example.com`, role: "admin" });
  const s = await acceptInvite(
    { token, name: `Staff ${n}`, password: "another long password" },
    { ...ctx, ip: `192.0.2.${n}` },
  );
  return (await adminFromSessionToken(s.token))!;
}

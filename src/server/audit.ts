import "server-only";
import { db, t, type Tx } from "./db";
import type { Actor } from "./policy";

export async function audit(
  actor: Actor,
  action: string,
  target?: { kind: string; id: string },
  metadata?: Record<string, unknown>,
  tx?: Tx,
) {
  await (tx ?? db()).insert(t.auditLog).values({
    actorKind: actor.kind,
    actorId:
      actor.kind === "admin" ? actor.userId : actor.kind === "visitor" ? actor.sessionId : null,
    action,
    targetKind: target?.kind,
    targetId: target?.id,
    metadata,
  });
}

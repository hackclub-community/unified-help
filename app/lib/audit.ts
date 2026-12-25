import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";

export type AuditActor = {
  userId: string | null;
  slackId: string | null;
};

export type AuditEntry = {
  action: string;
  targetType: string;
  targetId?: string | null;
  programId?: string | null;
  details?: Prisma.InputJsonObject;
};

export async function writeAuditLog(actor: AuditActor, entry: AuditEntry) {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: actor.userId,
        actorSlackId: actor.slackId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        programId: entry.programId ?? null,
        details: entry.details,
      },
    });
  } catch (e) {
    console.error("Failed to write audit log: ", entry.action, e);
  }
}

export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (before[key] !== after[key]) {
      changes[key] = { from: before[key] ?? null, to: after[key] ?? null };
    }
  }
  return changes as Prisma.InputJsonObject;
}

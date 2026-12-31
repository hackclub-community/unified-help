import { headers } from "next/headers";
import { after } from "next/server";
import { auth } from "./auth";
import { prisma } from "./prisma";
import {
  actorLabel,
  recordSuspiciousActivity,
  type SuspiciousActor,
} from "./suspicious";
import { notifyAdmins } from "./slack";
import { writeAuditLog } from "./audit";

const DESTRUCTIVE_ACTIONS = ["program.delete", "ticket.delete", "user.ban"];
const BURST_WINDOW_MS = 10 * 60 * 1000;
const BURST_THRESHOLD = 5;

async function currentActor(): Promise<SuspiciousActor> {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  return {
    userId: session?.user?.id ?? null,
    slackId: session?.user?.slackId ?? null,
    name: session?.user?.name ?? null,
  };
}

export async function denyAccess(
  action: string,
  reason: string,
  message: string = "unauthorized",
) {
  const actor = await currentActor();
  after(() =>
    recordSuspiciousActivity(
      actor,
      {
        action: "access.denied",
        targetType: "action",
        targetId: action,
        details: { reason },
      },
      `a rejected request to ${action} (${reason})`,
    ),
  );
  return new Error(message);
}

export async function logUnauthorizedPageAccess(
  path: string,
  route: string = path,
) {
  const actor = await currentActor();
  const anonymous = !actor.userId;
  after(() =>
    recordSuspiciousActivity(
      actor,
      {
        action: "access.unauthorized_page",
        targetType: "page",
        targetId: path,
        details: { path },
      },
      `a visit to ${path} without permission`,
      anonymous ? `anon-page:${route}` : undefined,
    ),
  );
}

export async function recordAuditLogAccess(page: number) {
  const actor = await currentActor();
  after(async () => {
    await writeAuditLog(
      { userId: actor.userId, slackId: actor.slackId },
      {
        action: "audit_log.view",
        targetType: "audit_log",
        details: { page },
      },
    );
    await notifyAdmins(
      `${actorLabel(actor)} viewed the Unified Help audit log (page ${page}).`,
    );
  });
}

export async function watchDestructiveActivity() {
  const actor = await currentActor();
  if (!actor.userId) return;
  after(async () => {
    const count = await prisma.auditLog.count({
      where: {
        actorUserId: actor.userId,
        action: { in: DESTRUCTIVE_ACTIONS },
        createdAt: { gte: new Date(Date.now() - BURST_WINDOW_MS) },
      },
    });
    if (count < BURST_THRESHOLD) return;
    await recordSuspiciousActivity(
      actor,
      {
        action: "security.destructive_burst",
        targetType: "user",
        targetId: actor.userId,
        details: { count, windowMinutes: BURST_WINDOW_MS / 60000 },
      },
      `${count} deletes or bans in the last ${BURST_WINDOW_MS / 60000} minutes`,
    );
  });
}

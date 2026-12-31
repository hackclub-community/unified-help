import { writeAuditLog, type AuditEntry } from "./audit";
import { notifyAdmins } from "./slack";
import { notifyAdminsThrottled } from "./alert-throttle";

export type SuspiciousActor = {
  userId: string | null;
  slackId: string | null;
  name?: string | null;
};

export function escapeSlack(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function actorLabel(actor: SuspiciousActor) {
  if (actor.slackId) return `<@${actor.slackId}>`;
  if (actor.name) return escapeSlack(actor.name);
  if (actor.userId) return `user ${actor.userId}`;
  return "an unauthenticated visitor";
}

export async function recordSuspiciousActivity(
  actor: SuspiciousActor,
  entry: AuditEntry,
  summary: string,
  alertKey?: string,
) {
  await writeAuditLog(
    { userId: actor.userId, slackId: actor.slackId },
    entry,
  );
  const text = `Suspicious activity on Unified Help: ${escapeSlack(summary)}. Actor: ${actorLabel(actor)}.`;
  if (alertKey) {
    await notifyAdminsThrottled(alertKey, text);
  } else {
    await notifyAdmins(text);
  }
}

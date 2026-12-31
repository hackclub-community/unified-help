import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { notifyAdmins } from "./slack";

const EVENT_COOLDOWN_MS = 15 * 60 * 1000;
const GLOBAL_COOLDOWN_MS = 60 * 1000;
const QUEUE_LIMIT = 20;
const GLOBAL_KEY = "__global__";
const EPOCH = new Date(0);

type Decision =
  | { kind: "send"; text: string }
  | { kind: "suppressed" }
  | { kind: "queued" };

type Tx = Prisma.TransactionClient;

function withCount(text: string, count: number) {
  return count > 0 ? `${text} (+${count} similar since the last alert)` : text;
}

async function lockGlobal(tx: Tx) {
  await tx.$executeRaw`INSERT INTO "AlertState" ("key", "lastSentAt", "suppressedCount") VALUES (${GLOBAL_KEY}, ${EPOCH}, 0) ON CONFLICT ("key") DO NOTHING`;
  await tx.$queryRaw`SELECT "key" FROM "AlertState" WHERE "key" = ${GLOBAL_KEY} FOR UPDATE`;
  return tx.alertState.findUniqueOrThrow({ where: { key: GLOBAL_KEY } });
}

// Builds one digest from the queue (plus the current event, if any), clears
// the queue, and marks every included event as sent.
async function sendDigest(
  tx: Tx,
  now: number,
  global: { suppressedCount: number },
  current: { key: string; text: string; suppressedCount: number } | null,
): Promise<string> {
  const pending = await tx.pendingAlert.findMany({
    orderBy: { createdAt: "asc" },
  });
  const others = pending.filter((p) => p.key !== current?.key);
  const own = pending.find((p) => p.key === current?.key);
  await tx.pendingAlert.deleteMany({
    where: { key: { in: pending.map((p) => p.key) } },
  });

  const otherStates = await tx.alertState.findMany({
    where: { key: { in: others.map((p) => p.key) } },
  });
  const suppressedByKey = new Map(
    otherStates.map((s) => [s.key, s.suppressedCount]),
  );

  const lines: string[] = [];
  if (current) {
    lines.push(
      withCount(current.text, current.suppressedCount + (own?.count ?? 0)),
    );
  }
  for (const p of others) {
    lines.push(
      withCount(p.text, (suppressedByKey.get(p.key) ?? 0) + p.count),
    );
  }
  if (global.suppressedCount > 0) {
    lines.push(
      `${global.suppressedCount} alert(s) were dropped because the notification queue was full.`,
    );
  }

  const sentKeys = [
    ...(current ? [current.key] : []),
    ...others.map((p) => p.key),
  ];
  await tx.alertState.updateMany({
    where: { key: { in: sentKeys } },
    data: { lastSentAt: new Date(now), suppressedCount: 0 },
  });
  await tx.alertState.update({
    where: { key: GLOBAL_KEY },
    data: { lastSentAt: new Date(now), suppressedCount: 0 },
  });

  return lines.join("\n");
}

async function decide(
  key: string,
  text: string,
  now: number,
): Promise<Decision> {
  return prisma.$transaction(async (tx) => {
    const global = await lockGlobal(tx);
    const event = await tx.alertState.upsert({
      where: { key },
      create: { key, lastSentAt: EPOCH },
      update: {},
    });

    if (now - event.lastSentAt.getTime() < EVENT_COOLDOWN_MS) {
      await tx.alertState.update({
        where: { key },
        data: { suppressedCount: { increment: 1 } },
      });
      return { kind: "suppressed" };
    }

    if (now - global.lastSentAt.getTime() < GLOBAL_COOLDOWN_MS) {
      const queued = await tx.pendingAlert.findUnique({ where: { key } });
      if (!queued && (await tx.pendingAlert.count()) >= QUEUE_LIMIT) {
        await tx.alertState.update({
          where: { key: GLOBAL_KEY },
          data: { suppressedCount: { increment: 1 } },
        });
        return { kind: "suppressed" };
      }
      await tx.pendingAlert.upsert({
        where: { key },
        create: { key, text },
        update: { text, count: { increment: 1 } },
      });
      return { kind: "queued" };
    }

    const digest = await sendDigest(tx, now, global, {
      key,
      text,
      suppressedCount: event.suppressedCount,
    });
    return { kind: "send", text: digest };
  });
}

// Lock-free fast path for the common flood case: the event is already inside
// its cooldown. lastSentAt only moves forward, so a stale read can't wrongly
// suppress an alert, and the increment is atomic.
async function suppressIfEventCoolingDown(key: string, now: number) {
  const event = await prisma.alertState.findUnique({
    where: { key },
    select: { lastSentAt: true },
  });
  if (!event || now - event.lastSentAt.getTime() >= EVENT_COOLDOWN_MS) {
    return false;
  }
  await prisma.alertState.update({
    where: { key },
    data: { suppressedCount: { increment: 1 } },
  });
  return true;
}

export async function notifyAdminsThrottled(key: string, text: string) {
  try {
    const now = Date.now();
    if (await suppressIfEventCoolingDown(key, now)) return;
    const decision = await decide(key, text, now);
    if (decision.kind === "send") await notifyAdmins(decision.text);
  } catch (e) {
    console.error("Failed to throttle admin alert: ", key, e);
  }
}

// Sends queued alerts once the global cooldown has elapsed. Intended to be
// called periodically (e.g. by cron) so queued alerts don't wait for the next
// alert to arrive. Returns the number of queued entries sent.
export async function flushAdminAlerts(): Promise<number> {
  try {
    const digest = await prisma.$transaction(async (tx) => {
      const global = await lockGlobal(tx);
      const pendingCount = await tx.pendingAlert.count();
      if (pendingCount === 0) return null;
      const now = Date.now();
      if (now - global.lastSentAt.getTime() < GLOBAL_COOLDOWN_MS) return null;
      const text = await sendDigest(tx, now, global, null);
      return { count: pendingCount, text };
    });
    if (!digest) return 0;
    await notifyAdmins(digest.text);
    return digest.count;
  } catch (e) {
    console.error("Failed to flush queued admin alerts: ", e);
    return 0;
  }
}

'use server'
// Statistics shared by the web dashboard (via app/lib/data.ts) and the MCP
// server. These functions do no auth checks: callers must do them.
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "../prisma";
import type { AnswerActivity } from "../types";

// "all" is the cross-program view, so it applies no program filter
export function scopeProgramId(programId: string | undefined | null) {
  return !programId || programId === "all" ? undefined : programId;
}

// Program filter for a query. `allowed` is the set of programs an MCP caller
// helps with; without it (the web dashboard) the filter is just the requested
// program. A requested program outside `allowed` matches nothing.
export function programScope(
  programId: string | undefined | null,
  allowed?: string[],
) {
  const id = scopeProgramId(programId);
  if (!allowed) return id;
  if (id) return allowed.includes(id) ? id : { in: [] as string[] };
  return { in: allowed };
}

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

// REVIEWER NOTE: The activity-bucketing code below was made with Claude Code.
// I didn't spend much tracked time on this.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_MS = 86400000;

export function bucketReplyActivity(
  replies: { dateCreated: Date; ticketId: string }[],
  spanStart?: Date,
  spanEnd?: Date,
): AnswerActivity {
  const emptyWeekday = () => WEEKDAYS.map((day) => ({ day, average: 0 }));
  const emptyHour = () =>
    Array.from({ length: 24 }, (_, hour) => ({
      hour: `${hour}:00`,
      average: 0,
    }));

  if (replies.length === 0) {
    return { byDate: [], byWeekday: emptyWeekday(), byHour: emptyHour() };
  }

  const perDay = new Map<string, Set<string>>(); // dateKey -> distinct ticketIds
  const perHour = new Map<string, Set<string>>(); // dateKey|hour -> distinct ticketIds
  const repliesByDay = new Map<string, number>();

  let minTime = Infinity;
  let maxTime = -Infinity;

  for (const reply of replies) {
    const d = reply.dateCreated;
    const time = d.getTime();
    if (time < minTime) minTime = time;
    if (time > maxTime) maxTime = time;

    const dateKey = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
    const hourKey = `${dateKey}|${d.getUTCHours()}`;

    repliesByDay.set(dateKey, (repliesByDay.get(dateKey) ?? 0) + 1);

    if (!perDay.has(dateKey)) perDay.set(dateKey, new Set());
    perDay.get(dateKey)!.add(reply.ticketId);
    if (!perHour.has(hourKey)) perHour.set(hourKey, new Set());
    perHour.get(hourKey)!.add(reply.ticketId);
  }

  const utcDayStart = (d: Date) =>
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const startDay = utcDayStart(spanStart ?? new Date(minTime));
  const endDay = utcDayStart(spanEnd ?? new Date(maxTime));
  const totalDays = Math.max(1, Math.round((endDay - startDay) / DAY_MS) + 1);

  const weekdayOccurrences = new Array(7).fill(0);
  for (let t = startDay; t <= endDay; t += DAY_MS) {
    weekdayOccurrences[new Date(t).getUTCDay()]++;
  }

  const weekdayTotals = new Array(7).fill(0);
  for (const [dateKey, ticketIds] of perDay) {
    const [y, m, day] = dateKey.split("-").map(Number);
    weekdayTotals[new Date(Date.UTC(y, m, day)).getUTCDay()] += ticketIds.size;
  }

  const hourTotals = new Array(24).fill(0);
  for (const [hourKey, ticketIds] of perHour) {
    hourTotals[Number(hourKey.split("|")[1])] += ticketIds.size;
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  const byDate = [];
  for (let t = startDay; t <= endDay; t += DAY_MS) {
    const date = new Date(t);
    const dateKey = `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
    byDate.push({
      date: date.toISOString().slice(0, 10),
      replies: repliesByDay.get(dateKey) ?? 0,
    });
  }

  return {
    byDate,
    byWeekday: WEEKDAYS.map((day, i) => ({
      day,
      average: weekdayOccurrences[i]
        ? round(weekdayTotals[i] / weekdayOccurrences[i])
        : 0,
    })),
    byHour: hourTotals.map((total, hour) => ({
      hour: `${hour}:00`,
      average: round(total / totalDays),
    })),
  };
}

function dateRange(oldest: Date, newest: Date) {
  return { gte: oldest, lte: newest };
}

// ---- Program-level stats (moved from data.ts) ----

export async function getHangTime(
  programId: string,
  oldest: Date,
  newest: Date,
  allowed?: string[],
) {
  const tickets = await prisma.ticket.findMany({
    where: {
      programId: programScope(programId, allowed),
      responseTime: { not: 0 },
      dateCreated: dateRange(oldest, newest),
    },
    select: { responseTime: true },
  });
  const times = tickets.map((t) => t.responseTime);
  return { median: median(times), average: average(times) };
}

export async function getResolveTime(
  programId: string,
  oldest: Date,
  newest: Date,
  allowed?: string[],
) {
  const tickets = await prisma.ticket.findMany({
    where: {
      programId: programScope(programId, allowed),
      resolveTime: { not: 0 },
      responseTime: { not: 0 },
      assignees: { some: {} },
      dateCreated: dateRange(oldest, newest),
    },
    select: { resolveTime: true },
  });
  const times = tickets.map((t) => t.resolveTime);
  return { median: median(times), average: average(times) };
}

export async function getProgramTicketDistribution(
  oldest: Date,
  newest: Date,
  allowed?: string[],
) {
  const counts = await prisma.ticket.groupBy({
    by: ["programId", "status"],
    where: {
      dateCreated: dateRange(oldest, newest),
      programId: programScope(undefined, allowed),
    },
    _count: { _all: true },
  });
  const programs = await prisma.program.findMany({
    where: allowed ? { id: { in: allowed } } : undefined,
    select: { id: true, name: true, logo: true },
  });
  const byId = new Map(programs.map((p) => [p.id, p]));
  const rows = new Map<
    string,
    {
      programId: string;
      name: string;
      logo: string | null;
      tickets: number;
      open: number;
      assigned: number;
      resolved: number;
    }
  >();
  for (const c of counts) {
    let row = rows.get(c.programId);
    if (!row) {
      const program = byId.get(c.programId);
      row = {
        programId: c.programId,
        name: program?.name ?? "Unknown program",
        logo: program?.logo ?? null,
        tickets: 0,
        open: 0,
        assigned: 0,
        resolved: 0,
      };
      rows.set(c.programId, row);
    }
    const n = c._count._all;
    row.tickets += n;
    if (c.status === 0) row.open += n;
    else if (c.status === 1) row.assigned += n;
    else if (c.status === 2) row.resolved += n;
  }
  return Array.from(rows.values()).sort((a, b) => b.tickets - a.tickets);
}

// Per-helper assigned and resolved counts (the leaderboard).
export async function getResolvedTicketsCount(
  programId: string,
  oldest: Date,
  newest: Date,
  allowed?: string[],
) {
  const scope = programScope(programId, allowed);
  const range = dateRange(oldest, newest);
  const users = await prisma.slackUser.findMany({
    where: { programs: { some: { id: scope } } },
    select: {
      id: true,
      username: true,
      isBot: true,
      programs: true,
      _count: {
        select: {
          programs: { where: { id: scope } },
          createdTickets: { where: { programId: scope, dateCreated: range } },
          users: true,
        },
      },
      assignedTickets: {
        where: { programId: scope, dateCreated: range },
        select: { id: true },
      },
      resolvedTickets: {
        where: { programId: scope, dateCreated: range },
        select: { id: true, assignees: { select: { id: true } } },
      },
    },
  });

  return users.map((u) => ({
    id: u.id,
    username: u.username,
    isBot: u.isBot,
    programs: u.programs,
    _count: {
      ...u._count,
      assignedTickets: u.assignedTickets.length,
      resolvedTickets: u.resolvedTickets.filter((t) =>
        t.assignees.some((a) => a.id === u.id),
      ).length,
    },
  }));
}

// Totals limited to the given programs, for MCP callers.
export async function getScopedTotals(allowed: string[]) {
  const programs = { in: allowed };
  const [tickets, replies, helpers] = await Promise.all([
    prisma.ticket.count({ where: { programId: programs } }),
    prisma.reply.count({ where: { ticket: { programId: programs } } }),
    prisma.slackUser.count({ where: { programs: { some: { id: programs } } } }),
  ]);
  return { programs: allowed.length, tickets, replies, helpers };
}

export async function getAllStats() {
  const [tickets, replies, slackUsers, helpers, registered, programs] =
    await Promise.all([
      prisma.ticket.count(),
      prisma.reply.count(),
      prisma.slackUser.count(),
      prisma.slackUser.count({ where: { programs: { some: {} } } }),
      prisma.user.count(),
      prisma.program.count(),
    ]);
  return { programs, tickets, replies, helpers, registered, slackUsers };
}

export async function getProgramReplyActivity(
  programId: string,
  oldest: Date,
  newest: Date,
  allowed?: string[],
): Promise<AnswerActivity> {
  const replies = await prisma.reply.findMany({
    where: {
      ticket: { programId: programScope(programId, allowed) },
      dateCreated: dateRange(oldest, newest),
    },
    select: { dateCreated: true, ticketId: true },
  });
  return bucketReplyActivity(replies, oldest, newest);
}

// ---- Per-user stats (moved from data.ts) ----

export async function getAllAssignedAndResolvedTicketsCount(
  userId: string,
  programId?: string,
  allowed?: string[],
) {
  return await prisma.ticket.count({
    where: {
      programId: programScope(programId, allowed),
      status: 2,
      assignees: { some: { id: userId } },
    },
  });
}

export async function getUserRepliesCount(
  userId: string,
  programId?: string,
  allowed?: string[],
) {
  return await prisma.reply.count({
    where: {
      slackUserId: userId,
      ticket: { programId: programScope(programId, allowed) },
    },
  });
}

export async function getUserFirstResponseTime(
  userId: string,
  oldest: Date,
  newest: Date,
  programId?: string,
  allowed?: string[],
) {
  // Counts any ticket claimed FIRST by the user. Replying after someone else
  // already claimed the ticket isn't counted.
  const tickets = await prisma.ticket.findMany({
    where: {
      firstResponseUserId: userId,
      programId: programScope(programId, allowed),
      responseTime: { not: 0 },
      dateCreated: dateRange(oldest, newest),
    },
    select: { responseTime: true },
  });
  const times = tickets.map((t) => t.responseTime);
  return { avg: average(times), median: median(times) };
}

export async function getUserResolveTime(
  userId: string,
  oldest: Date,
  newest: Date,
  programId?: string,
  allowed?: string[],
) {
  const tickets = await prisma.ticket.findMany({
    where: {
      programId: programScope(programId, allowed),
      resolverId: userId,
      resolveTime: { not: 0 },
      assignees: { some: { id: userId } },
      dateCreated: dateRange(oldest, newest),
    },
    select: { resolveTime: true },
  });
  const times = tickets.map((t) => t.resolveTime);
  return { avg: average(times), median: median(times) };
}

export async function getUserAnswerActivity(
  userId: string,
  programId?: string,
  allowed?: string[],
): Promise<AnswerActivity> {
  const scope = programScope(programId, allowed);
  const replies = await prisma.reply.findMany({
    where: {
      slackUserId: userId,
      ticket: scope === undefined ? undefined : { programId: scope },
    },
    select: { dateCreated: true, ticketId: true },
  });
  return bucketReplyActivity(replies);
}

// ---- Insights used by the MCP server ----

export async function getStatusCounts(
  programId: string | undefined,
  oldest: Date,
  newest: Date,
  slackId?: string | null,
  allowed?: string[],
) {
  const scope = programScope(programId, allowed);
  const where = { programId: scope, dateCreated: dateRange(oldest, newest) };
  const [byStatus, assignedToMe, unanswered] = await Promise.all([
    prisma.ticket.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    slackId
      ? prisma.ticket.count({
          where: {
            ...where,
            status: 1,
            assignees: { some: { id: slackId } },
          },
        })
      : Promise.resolve(null),
    prisma.ticket.count({
      where: { ...where, status: { not: 2 }, firstResponseUserId: null },
    }),
  ]);
  const count = (s: number) =>
    byStatus.find((b) => b.status === s)?._count._all ?? 0;
  return {
    total: byStatus.reduce((n, b) => n + b._count._all, 0),
    open: count(0),
    assigned: count(1),
    resolved: count(2),
    unansweredOpen: unanswered,
    assignedToMe,
  };
}

export type TimeseriesInterval = "day" | "week" | "month";

type TimeseriesRow = {
  bucket: Date;
  program_id: string | null;
  created: number;
  resolved_of_created: number;
  responded: number;
  avg_response: number | null;
  median_response: number | null;
  avg_resolve: number | null;
  median_resolve: number | null;
};

function bucketKey(d: Date) {
  return d.toISOString().slice(0, 10);
}

function startOfBucket(d: Date, interval: TimeseriesInterval) {
  const x = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
  if (interval === "week") {
    // Postgres date_trunc('week') starts weeks on Monday
    const day = (x.getUTCDay() + 6) % 7;
    x.setUTCDate(x.getUTCDate() - day);
  } else if (interval === "month") {
    x.setUTCDate(1);
  }
  return x;
}

function nextBucket(d: Date, interval: TimeseriesInterval) {
  const x = new Date(d);
  if (interval === "day") x.setUTCDate(x.getUTCDate() + 1);
  else if (interval === "week") x.setUTCDate(x.getUTCDate() + 7);
  else x.setUTCMonth(x.getUTCMonth() + 1);
  return x;
}

// Ticket volume and response/resolve times per day, week or month. Times are
// in seconds. With splitByProgram, each program gets its own series.
export async function getTicketTimeseries(opts: {
  programIds?: string[];
  allowed?: string[];
  oldest: Date;
  newest: Date;
  interval: TimeseriesInterval;
  splitByProgram: boolean;
}) {
  const { oldest, newest, interval, splitByProgram, allowed } = opts;
  let programIds = opts.programIds;
  if (allowed) {
    programIds = programIds?.length
      ? programIds.filter((id) => allowed.includes(id))
      : allowed;
    if (programIds.length === 0) return [];
  }
  const programFilter =
    programIds && programIds.length > 0
      ? Prisma.sql`AND t."programId" IN (${Prisma.join(programIds)})`
      : Prisma.empty;
  const programCol = splitByProgram
    ? Prisma.sql`t."programId"`
    : Prisma.sql`NULL::text`;

  const created = await prisma.$queryRaw<TimeseriesRow[]>`
    SELECT
      date_trunc(${interval}::text, t."dateCreated") AS bucket,
      ${programCol} AS program_id,
      COUNT(*)::int AS created,
      (COUNT(*) FILTER (WHERE t.status = 2))::int AS resolved_of_created,
      (COUNT(*) FILTER (WHERE t."responseTime" > 0))::int AS responded,
      AVG(t."responseTime") FILTER (WHERE t."responseTime" > 0) AS avg_response,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY t."responseTime")
        FILTER (WHERE t."responseTime" > 0) AS median_response,
      AVG(t."resolveTime") FILTER (WHERE t."resolveTime" > 0 AND t."responseTime" > 0) AS avg_resolve,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY t."resolveTime")
        FILTER (WHERE t."resolveTime" > 0 AND t."responseTime" > 0) AS median_resolve
    FROM "Ticket" t
    WHERE t."dateCreated" >= ${oldest} AND t."dateCreated" <= ${newest}
    ${programFilter}
    GROUP BY 1, 2
  `;

  const resolved = await prisma.$queryRaw<
    { bucket: Date; program_id: string | null; resolved: number }[]
  >`
    SELECT
      date_trunc(${interval}::text, t."resolveDate") AS bucket,
      ${programCol} AS program_id,
      COUNT(*)::int AS resolved
    FROM "Ticket" t
    WHERE t.status = 2 AND t."resolveDate" IS NOT NULL
      AND t."resolveDate" >= ${oldest} AND t."resolveDate" <= ${newest}
    ${programFilter}
    GROUP BY 1, 2
  `;

  const replies = await prisma.$queryRaw<
    { bucket: Date; program_id: string | null; replies: number }[]
  >`
    SELECT
      date_trunc(${interval}::text, r."dateCreated") AS bucket,
      ${programCol} AS program_id,
      COUNT(*)::int AS replies
    FROM "Reply" r
    JOIN "Ticket" t ON t.id = r."ticketId"
    JOIN "SlackUser" su ON su.id = r."slackUserId"
    WHERE su."isBot" = false
      AND r."dateCreated" >= ${oldest} AND r."dateCreated" <= ${newest}
    ${programFilter}
    GROUP BY 1, 2
  `;

  const seriesKeys = new Set<string>();
  const key = (programId: string | null, bucket: Date) =>
    `${programId ?? "all"}|${bucketKey(bucket)}`;
  const createdBy = new Map<string, TimeseriesRow>();
  for (const r of created) {
    seriesKeys.add(r.program_id ?? "all");
    createdBy.set(key(r.program_id, r.bucket), r);
  }
  const resolvedBy = new Map<string, number>();
  for (const r of resolved) {
    seriesKeys.add(r.program_id ?? "all");
    resolvedBy.set(key(r.program_id, r.bucket), r.resolved);
  }
  const repliesBy = new Map<string, number>();
  for (const r of replies) {
    seriesKeys.add(r.program_id ?? "all");
    repliesBy.set(key(r.program_id, r.bucket), r.replies);
  }
  if (seriesKeys.size === 0) seriesKeys.add("all");

  const programNames = splitByProgram
    ? new Map(
        (
          await prisma.program.findMany({
            where: { id: { in: [...seriesKeys] } },
            select: { id: true, name: true },
          })
        ).map((p) => [p.id, p.name]),
      )
    : new Map<string, string>();

  const round = (n: number | null) =>
    n === null || n === undefined ? null : Math.round(Number(n));

  return [...seriesKeys].map((series) => {
    const points = [];
    for (
      let b = startOfBucket(oldest, interval);
      b <= newest;
      b = nextBucket(b, interval)
    ) {
      const k = `${series}|${bucketKey(b)}`;
      const c = createdBy.get(k);
      points.push({
        bucketStart: bucketKey(b),
        ticketsCreated: c?.created ?? 0,
        ticketsResolved: resolvedBy.get(k) ?? 0,
        createdAndNowResolved: c?.resolved_of_created ?? 0,
        helperReplies: repliesBy.get(k) ?? 0,
        avgFirstResponseSeconds: round(c?.avg_response ?? null),
        medianFirstResponseSeconds: round(c?.median_response ?? null),
        avgResolveSeconds: round(c?.avg_resolve ?? null),
        medianResolveSeconds: round(c?.median_resolve ?? null),
      });
    }
    return {
      programId: series === "all" ? null : series,
      programName: series === "all" ? null : programNames.get(series) ?? null,
      points,
    };
  });
}

// Ticket counts and timings grouped by tag for one program.
export async function getTagBreakdown(
  programId: string,
  oldest: Date,
  newest: Date,
) {
  const rows = await prisma.$queryRaw<
    {
      id: string;
      name: string;
      total: number;
      open: number;
      assigned: number;
      resolved: number;
      avg_response: number | null;
      median_response: number | null;
      avg_resolve: number | null;
      median_resolve: number | null;
    }[]
  >`
    SELECT
      tg.id, tg.name,
      COUNT(t.id)::int AS total,
      (COUNT(t.id) FILTER (WHERE t.status = 0))::int AS open,
      (COUNT(t.id) FILTER (WHERE t.status = 1))::int AS assigned,
      (COUNT(t.id) FILTER (WHERE t.status = 2))::int AS resolved,
      AVG(t."responseTime") FILTER (WHERE t."responseTime" > 0) AS avg_response,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY t."responseTime")
        FILTER (WHERE t."responseTime" > 0) AS median_response,
      AVG(t."resolveTime") FILTER (WHERE t."resolveTime" > 0) AS avg_resolve,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY t."resolveTime")
        FILTER (WHERE t."resolveTime" > 0) AS median_resolve
    FROM "Tag" tg
    LEFT JOIN "_TagToTicket" tt ON tt."A" = tg.id
    LEFT JOIN "Ticket" t ON t.id = tt."B"
      AND t."dateCreated" >= ${oldest} AND t."dateCreated" <= ${newest}
    WHERE tg."programId" = ${programId}
    GROUP BY tg.id, tg.name
    ORDER BY total DESC, tg.name ASC
  `;
  const [untagged, total] = await Promise.all([
    prisma.ticket.count({
      where: {
        programId,
        dateCreated: dateRange(oldest, newest),
        tag: { none: {} },
      },
    }),
    prisma.ticket.count({
      where: { programId, dateCreated: dateRange(oldest, newest) },
    }),
  ]);
  const round = (n: number | null) =>
    n === null || n === undefined ? null : Math.round(Number(n));
  return {
    totalTickets: total,
    untaggedTickets: untagged,
    tags: rows.map((r) => ({
      tagId: r.id,
      name: r.name,
      tickets: r.total,
      open: r.open,
      assigned: r.assigned,
      resolved: r.resolved,
      avgFirstResponseSeconds: round(r.avg_response),
      medianFirstResponseSeconds: round(r.median_response),
      avgResolveSeconds: round(r.avg_resolve),
      medianResolveSeconds: round(r.median_resolve),
    })),
  };
}

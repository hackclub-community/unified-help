// Read queries for the MCP server. Like the web app, any signed-in user can
// read tickets and stats; internal notes need helper access to the program.
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "../prisma";
import { type Actor, ServiceError, isHelperOf, isOrgOf } from "./actor";
import { programScope, scopeProgramId } from "./stats";

const STATUS_NAMES = ["open", "assigned", "resolved"] as const;
export type StatusName = (typeof STATUS_NAMES)[number];

export function statusName(status: number): StatusName | "unknown" {
  return STATUS_NAMES[status] ?? "unknown";
}

export function statusNumber(name: StatusName) {
  return STATUS_NAMES.indexOf(name);
}

function appUrl(path: string) {
  const base = (process.env["BETTER_AUTH_URL"] ?? "").replace(/\/+$/, "");
  return `${base}${path}`;
}

export function ticketUrl(ticket: { id: string; programId: string }) {
  return appUrl(`/dashboard/programs/${ticket.programId}/tickets/${ticket.id}`);
}

export function slackPermalink(channelId: string, ts: string) {
  return `https://hackclub.slack.com/archives/${channelId}/p${ts.replace(".", "")}`;
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function secondsSince(d: Date) {
  return Math.round((Date.now() - d.getTime()) / 1000);
}

const ticketSummaryInclude = {
  slackUser: { select: { id: true, username: true } },
  assignees: { select: { id: true, username: true } },
  program: { select: { id: true, name: true } },
  tag: { select: { id: true, name: true } },
  _count: { select: { replies: true } },
  replies: {
    where: { slackUser: { isBot: false } },
    orderBy: { dateCreated: "desc" },
    take: 1,
    select: {
      dateCreated: true,
      slackUser: { select: { programs: { select: { id: true } } } },
    },
  },
} satisfies Prisma.TicketInclude;

type TicketSummaryRow = Prisma.TicketGetPayload<{
  include: typeof ticketSummaryInclude;
}>;

function toTicketSummary(t: TicketSummaryRow, previewLength = 280) {
  const last = t.replies[0];
  const lastReplyByHelper =
    last?.slackUser.programs.some((p) => p.id === t.programId) ?? false;
  return {
    id: t.id,
    programId: t.programId,
    programName: t.program.name,
    status: statusName(t.status),
    needsReply: t.status !== 2 && !lastReplyByHelper,
    author: t.slackUser,
    createdAt: t.dateCreated.toISOString(),
    ageSeconds: secondsSince(t.dateCreated),
    lastHumanMessageAt: (last?.dateCreated ?? t.dateCreated).toISOString(),
    preview: truncate(t.message, previewLength),
    replyCount: t._count.replies,
    assignees: t.assignees,
    tags: t.tag,
    firstResponseSeconds: t.responseTime || null,
    resolveSeconds: t.resolveTime || null,
    url: ticketUrl(t),
  };
}

function programIdList(filter: string | { in: string[] } | undefined) {
  return typeof filter === "string" ? [filter] : filter?.in;
}

// IDs of unresolved tickets whose latest human message isn't from one of the
// program's helpers: the same "needs reply" rule as the ticket list.
async function needsReplyTicketIds(opts: {
  programIds?: string[];
  oldest?: Date;
  newest?: Date;
}) {
  if (opts.programIds?.length === 0) return [];
  const filters: Prisma.Sql[] = [Prisma.sql`t.status <> 2`];
  if (opts.programIds)
    filters.push(Prisma.sql`t."programId" IN (${Prisma.join(opts.programIds)})`);
  if (opts.oldest) filters.push(Prisma.sql`t."dateCreated" >= ${opts.oldest}`);
  if (opts.newest) filters.push(Prisma.sql`t."dateCreated" <= ${opts.newest}`);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT t.id FROM "Ticket" t
    WHERE ${Prisma.join(filters, " AND ")}
      AND NOT EXISTS (
        SELECT 1 FROM "_ProgramToSlackUser" ps
        WHERE ps."A" = t."programId" AND ps."B" = (
          SELECT r."slackUserId" FROM "Reply" r
          JOIN "SlackUser" su ON su.id = r."slackUserId"
          WHERE r."ticketId" = t.id AND su."isBot" = false
          ORDER BY r."dateCreated" DESC
          LIMIT 1
        )
      )
  `;
  return rows.map((r) => r.id);
}

export async function helperProgramIds(actor: Actor) {
  if (!actor.slackId) return [];
  const programs = await prisma.program.findMany({
    where: { assignedUsers: { some: { id: actor.slackId } } },
    select: { id: true },
  });
  return programs.map((p) => p.id);
}

// Programs MCP reads may cover: every program for admins, otherwise the ones
// the user helps with.
export async function readableProgramIds(actor: Actor) {
  if (!actor.isAdmin) return helperProgramIds(actor);
  const programs = await prisma.program.findMany({ select: { id: true } });
  return programs.map((p) => p.id);
}

// ---- Programs and people ----

export async function listPrograms(actor: Actor) {
  const helperOf = await helperProgramIds(actor);
  const readable = await readableProgramIds(actor);
  const programs = await prisma.program.findMany({
    where: { id: { in: readable } },
    include: {
      _count: { select: { tickets: true, assignedUsers: true } },
      usersOrganizing: { select: { id: true } },
    },
    orderBy: { name: "asc" },
  });
  const openCounts = await prisma.ticket.groupBy({
    by: ["programId"],
    where: { status: { not: 2 } },
    _count: { _all: true },
  });
  return programs.map((p) => ({
    id: p.id,
    name: p.name,
    channelId: p.channelId,
    managed: p.managed,
    totalTickets: p._count.tickets,
    unresolvedTickets:
      openCounts.find((c) => c.programId === p.id)?._count._all ?? 0,
    helpers: p._count.assignedUsers,
    youAreHelper: helperOf.includes(p.id),
    youAreOrganizer:
      actor.isAdmin || p.usersOrganizing.some((u) => u.id === actor.userId),
    canReplyViaMcp: p.allowReply && p.allowMcpReplies,
    canResolveViaUnifiedHelp: p.allowResolver,
    canResolveViaMcp: p.allowResolver && p.allowMcpResolve,
  }));
}

export async function getProgramDetail(actor: Actor, programId: string) {
  if (!(await readableProgramIds(actor)).includes(programId))
    throw new ServiceError("unauthorized");
  const p = await prisma.program.findUnique({
    where: { id: programId },
    include: {
      tags: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      assignedUsers: {
        select: { id: true, username: true, isBot: true },
        orderBy: { username: "asc" },
      },
      usersOrganizing: { select: { name: true, slackId: true } },
      poc: { select: { name: true, slackId: true } },
    },
  });
  if (!p) throw new ServiceError("Program not found");
  const [helper, org] = await Promise.all([
    isHelperOf(actor, programId),
    isOrgOf(actor, programId),
  ]);
  return {
    id: p.id,
    name: p.name,
    channelId: p.channelId,
    channelUrl: `https://hackclub.slack.com/archives/${p.channelId}`,
    helperChannelId: p.helperChannelId,
    managed: p.managed,
    allowReply: p.allowReply,
    allowMcpReplies: p.allowMcpReplies,
    allowMcpResolve: p.allowMcpResolve,
    mcpDisclosure: p.mcpDisclosure || null,
    allowResolver: p.allowResolver,
    resolveKeyword: p.resolveKeyword || null,
    supportBotName: p.supportBotName || null,
    tags: p.tags,
    helpers: p.assignedUsers,
    organizers: p.usersOrganizing,
    pointOfContact: p.poc,
    yourAccess: { helper, organizer: org, admin: actor.isAdmin },
    url: appUrl(`/dashboard/programs/${p.id}`),
  };
}

export async function searchUsers(
  query: string,
  allowed: string[],
  programId?: string,
) {
  const q = query.trim();
  if (!q) return [];
  return await prisma.slackUser.findMany({
    where: {
      isBot: false,
      OR: [
        { id: q },
        { username: { contains: q, mode: "insensitive" } },
      ],
      programs: { some: { id: programId ?? { in: allowed } } },
    },
    select: {
      id: true,
      username: true,
      programs: {
        where: { id: { in: allowed } },
        select: { id: true, name: true },
      },
    },
    orderBy: { username: "asc" },
    take: 25,
  });
}

// ---- Tickets ----

export type ListTicketsInput = {
  programId?: string;
  allowedProgramIds: string[];
  view?: "all" | "mine" | "unassigned" | "needs_reply";
  statuses?: StatusName[];
  assigneeId?: string;
  authorId?: string;
  tagIds?: string[];
  text?: string;
  createdAfter?: Date;
  createdBefore?: Date;
  sort?: "oldest" | "newest" | "slowest_response" | "slowest_resolve";
  limit: number;
  offset: number;
};

export async function listTickets(actor: Actor, input: ListTicketsInput) {
  const filters: Prisma.TicketWhereInput[] = [];
  const programId = programScope(input.programId, input.allowedProgramIds);
  filters.push({ programId });
  if (input.statuses?.length)
    filters.push({ status: { in: input.statuses.map(statusNumber) } });
  if (input.assigneeId)
    filters.push({ assignees: { some: { id: input.assigneeId } } });
  if (input.authorId) filters.push({ slackUserId: input.authorId });
  if (input.tagIds?.length)
    filters.push({ tag: { some: { id: { in: input.tagIds } } } });
  if (input.text)
    filters.push({ message: { contains: input.text, mode: "insensitive" } });
  if (input.createdAfter || input.createdBefore)
    filters.push({
      dateCreated: { gte: input.createdAfter, lte: input.createdBefore },
    });

  if (input.view === "mine") {
    if (!actor.slackId) throw new ServiceError("Your account has no linked Slack ID");
    filters.push({
      status: { in: [0, 1] },
      assignees: { some: { id: actor.slackId } },
    });
  } else if (input.view === "unassigned") {
    filters.push({ status: { in: [0, 1] }, assignees: { none: {} } });
  } else if (input.view === "needs_reply") {
    const ids = await needsReplyTicketIds({
      programIds: programIdList(programId),
      oldest: input.createdAfter,
      newest: input.createdBefore,
    });
    filters.push({ id: { in: ids } });
  }

  const orderBy: Prisma.TicketOrderByWithRelationInput =
    input.sort === "newest"
      ? { dateCreated: "desc" }
      : input.sort === "slowest_response"
        ? { responseTime: "desc" }
        : input.sort === "slowest_resolve"
          ? { resolveTime: "desc" }
          : { dateCreated: "asc" };

  const where: Prisma.TicketWhereInput = filters.length ? { AND: filters } : {};
  const [rows, total] = await Promise.all([
    prisma.ticket.findMany({
      where,
      include: ticketSummaryInclude,
      orderBy,
      skip: input.offset,
      take: input.limit,
    }),
    prisma.ticket.count({ where }),
  ]);
  return {
    total,
    offset: input.offset,
    hasMore: input.offset + rows.length < total,
    tickets: rows.map((t) => toTicketSummary(t)),
  };
}

export async function getTicketDetail(
  actor: Actor,
  ticketId: string,
  includeInternalNotes: boolean,
) {
  const t = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: {
      slackUser: { select: { id: true, username: true } },
      assignees: { select: { id: true, username: true } },
      resolver: { select: { id: true, username: true } },
      firstResponseUser: { select: { id: true, username: true } },
      program: true,
      tag: { select: { id: true, name: true } },
      replies: {
        orderBy: { dateCreated: "asc" },
        include: {
          slackUser: {
            select: {
              id: true,
              username: true,
              isBot: true,
              programs: { select: { id: true } },
            },
          },
        },
      },
    },
  });
  if (!t) throw new ServiceError("Ticket not found");

  if (!(await readableProgramIds(actor)).includes(t.programId))
    throw new ServiceError("unauthorized");
  const helper = await isHelperOf(actor, t.programId);
  const notes =
    includeInternalNotes && helper
      ? await prisma.iNote.findMany({
          where: { ticketId },
          include: { actor: { select: { id: true, username: true } } },
          orderBy: { dateCreated: "asc" },
        })
      : null;

  const humanReplies = t.replies.filter((r) => !r.slackUser.isBot);
  const last = humanReplies[humanReplies.length - 1];
  const lastByHelper =
    last?.slackUser.programs.some((p) => p.id === t.programId) ?? false;

  return {
    id: t.id,
    program: {
      id: t.program.id,
      name: t.program.name,
      managed: t.program.managed,
      allowReply: t.program.allowReply,
      allowMcpReplies: t.program.allowMcpReplies,
      allowMcpResolve: t.program.allowMcpResolve,
      allowResolver: t.program.allowResolver,
    },
    status: statusName(t.status),
    needsReply: t.status !== 2 && !lastByHelper,
    author: t.slackUser,
    createdAt: t.dateCreated.toISOString(),
    message: t.message,
    assignees: t.assignees,
    resolver: t.resolver,
    firstResponder: t.firstResponseUser,
    firstResponseSeconds: t.responseTime || null,
    resolveSeconds: t.resolveTime || null,
    resolvedAt: t.resolveDate?.toISOString() ?? null,
    tags: t.tag,
    availableTags: helper
      ? await prisma.tag.findMany({
          where: { programId: t.programId },
          select: { id: true, name: true },
        })
      : undefined,
    replies: t.replies.map((r) => ({
      id: r.id,
      author: { id: r.slackUser.id, username: r.slackUser.username },
      role: r.slackUser.isBot
        ? "bot"
        : r.slackUser.id === t.slackUserId
          ? "requester"
          : r.slackUser.programs.some((p) => p.id === t.programId)
            ? "helper"
            : "other",
      createdAt: r.dateCreated.toISOString(),
      message: r.message,
    })),
    internalNotes: notes?.map((n) => ({
      author: n.actor,
      createdAt: n.dateCreated.toISOString(),
      message: n.message,
    })),
    youAreHelper: helper,
    url: ticketUrl(t),
    slackUrl: slackPermalink(t.program.channelId, t.messageId),
  };
}

export async function searchTickets(opts: {
  query: string;
  programId?: string;
  statuses?: StatusName[];
  includeReplies: boolean;
  limit: number;
  allowedProgramIds: string[];
}) {
  const q = opts.query.trim();
  if (!q) return [];
  const programId = programScope(opts.programId, opts.allowedProgramIds);
  const rows = await prisma.ticket.findMany({
    where: {
      programId,
      ...(opts.statuses?.length
        ? { status: { in: opts.statuses.map(statusNumber) } }
        : {}),
      OR: [
        { id: q },
        { messageId: q },
        { message: { contains: q, mode: "insensitive" } },
        ...(opts.includeReplies
          ? [{ replies: { some: { message: { contains: q, mode: "insensitive" as const } } } }]
          : []),
      ],
    },
    include: ticketSummaryInclude,
    orderBy: { dateCreated: "desc" },
    take: opts.limit,
  });
  return rows.map((t) => toTicketSummary(t));
}

const STOP_WORDS = new Set(
  "a an and are as at be but by can could do does for from get got has have how i if in into is it its just me my not of on or our so that the their them then there these this to too was we were what when where which who why will with would you your hey hi hello please thanks thank help anyone know need able".split(
    " ",
  ),
);

function keywords(text: string, max: number) {
  const counts = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z0-9][a-z0-9'_-]{2,}/g) ?? []) {
    const w = raw.replace(/'s$/, "");
    if (STOP_WORDS.has(w) || /^\d+$/.test(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([w]) => w);
}

// Resolved tickets that share the most keywords with the given text, with
// the helpers' replies, so an AI can reuse how similar questions were answered.
export async function findSimilarResolvedTickets(opts: {
  text: string;
  programId?: string;
  excludeTicketId?: string;
  limit: number;
  allowedProgramIds: string[];
}) {
  const words = keywords(opts.text, 10);
  if (words.length === 0) return { keywords: [], tickets: [] };
  const programId = programScope(opts.programId, opts.allowedProgramIds);
  const candidates = await prisma.ticket.findMany({
    where: {
      programId,
      status: 2,
      id: opts.excludeTicketId ? { not: opts.excludeTicketId } : undefined,
      OR: words.map((w) => ({
        message: { contains: w, mode: "insensitive" as const },
      })),
    },
    include: {
      program: { select: { id: true, name: true } },
      replies: {
        orderBy: { dateCreated: "asc" },
        include: {
          slackUser: {
            select: {
              id: true,
              username: true,
              isBot: true,
              programs: { select: { id: true } },
            },
          },
        },
      },
    },
    orderBy: { dateCreated: "desc" },
    take: 300,
  });
  const scored = candidates
    .map((t) => {
      const msg = t.message.toLowerCase();
      const score = words.reduce((n, w) => n + (msg.includes(w) ? 1 : 0), 0);
      return { t, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit);
  return {
    keywords: words,
    tickets: scored.map(({ t, score }) => ({
      id: t.id,
      programId: t.programId,
      programName: t.program.name,
      matchedKeywords: score,
      createdAt: t.dateCreated.toISOString(),
      question: truncate(t.message, 1500),
      helperReplies: t.replies
        .filter(
          (r) =>
            !r.slackUser.isBot &&
            r.slackUser.programs.some((p) => p.id === t.programId),
        )
        .map((r) => ({
          author: r.slackUser.username,
          message: truncate(r.message, 1500),
        })),
      url: ticketUrl(t),
    })),
  };
}

// ---- Backlog and SLA ----

const AGE_BUCKETS: [string, number][] = [
  ["under_1h", 3600],
  ["1h_to_6h", 6 * 3600],
  ["6h_to_24h", 24 * 3600],
  ["1d_to_3d", 3 * 86400],
  ["3d_to_7d", 7 * 86400],
  ["over_7d", Infinity],
];

export async function getBacklogOverview(opts: {
  programId?: string;
  oldestLimit: number;
  allowedProgramIds: string[];
}) {
  const programId = programScope(opts.programId, opts.allowedProgramIds);
  const where: Prisma.TicketWhereInput = {
    programId,
    status: { not: 2 },
  };
  const [unresolved, needsReplyIds] = await Promise.all([
    prisma.ticket.findMany({
      where,
      select: {
        id: true,
        programId: true,
        dateCreated: true,
        status: true,
        firstResponseUserId: true,
        _count: { select: { assignees: true } },
      },
    }),
    needsReplyTicketIds({ programIds: programIdList(programId) }),
  ]);

  const ageBuckets = Object.fromEntries(AGE_BUCKETS.map(([k]) => [k, 0]));
  for (const t of unresolved) {
    const age = secondsSince(t.dateCreated);
    const bucket = AGE_BUCKETS.find(([, max]) => age < max)!;
    ageBuckets[bucket[0]]++;
  }

  const byProgram = new Map<string, { unresolved: number; needsReply: number; unanswered: number }>();
  const needsReplySet = new Set(needsReplyIds);
  for (const t of unresolved) {
    const row = byProgram.get(t.programId) ?? { unresolved: 0, needsReply: 0, unanswered: 0 };
    row.unresolved++;
    if (needsReplySet.has(t.id)) row.needsReply++;
    if (!t.firstResponseUserId) row.unanswered++;
    byProgram.set(t.programId, row);
  }
  const programNames = new Map(
    (
      await prisma.program.findMany({
        where: { id: { in: [...byProgram.keys()] } },
        select: { id: true, name: true },
      })
    ).map((p) => [p.id, p.name]),
  );

  const oldestUnanswered = await prisma.ticket.findMany({
    where: { ...where, firstResponseUserId: null },
    include: ticketSummaryInclude,
    orderBy: { dateCreated: "asc" },
    take: opts.oldestLimit,
  });
  const oldestNeedsReply = await prisma.ticket.findMany({
    where: { id: { in: needsReplyIds } },
    include: ticketSummaryInclude,
    orderBy: { dateCreated: "asc" },
    take: opts.oldestLimit,
  });

  return {
    unresolved: unresolved.length,
    open: unresolved.filter((t) => t.status === 0).length,
    assigned: unresolved.filter((t) => t.status === 1).length,
    unassigned: unresolved.filter((t) => t._count.assignees === 0).length,
    unanswered: unresolved.filter((t) => !t.firstResponseUserId).length,
    needsReply: needsReplyIds.length,
    unresolvedByAge: ageBuckets,
    byProgram:
      typeof programId === "string"
        ? undefined
      : [...byProgram.entries()]
          .map(([id, row]) => ({
            programId: id,
            programName: programNames.get(id) ?? null,
            ...row,
          }))
          .sort((a, b) => b.needsReply - a.needsReply),
    oldestUnanswered: oldestUnanswered.map((t) => toTicketSummary(t, 160)),
    oldestNeedsReply: oldestNeedsReply.map((t) => toTicketSummary(t, 160)),
  };
}

export async function getSlaReport(opts: {
  programId?: string;
  thresholdSeconds: number;
  oldest: Date;
  newest: Date;
  limit: number;
  allowedProgramIds: string[];
}) {
  const programId = programScope(opts.programId, opts.allowedProgramIds);
  const cutoff = new Date(Date.now() - opts.thresholdSeconds * 1000);
  const rangeWhere: Prisma.TicketWhereInput = {
    programId,
    dateCreated: { gte: opts.oldest, lte: opts.newest },
  };
  const [breachingNow, breachingNowCount, answered, slowAnswered] =
    await Promise.all([
      prisma.ticket.findMany({
        where: {
          programId,
          status: { not: 2 },
          firstResponseUserId: null,
          dateCreated: { lte: cutoff },
        },
        include: ticketSummaryInclude,
        orderBy: { dateCreated: "asc" },
        take: opts.limit,
      }),
      prisma.ticket.count({
        where: {
          programId,
          status: { not: 2 },
          firstResponseUserId: null,
          dateCreated: { lte: cutoff },
        },
      }),
      prisma.ticket.count({
        where: { ...rangeWhere, responseTime: { gt: 0 } },
      }),
      prisma.ticket.findMany({
        where: { ...rangeWhere, responseTime: { gt: opts.thresholdSeconds } },
        include: ticketSummaryInclude,
        orderBy: { responseTime: "desc" },
        take: opts.limit,
      }),
    ]);
  const slowAnsweredCount = await prisma.ticket.count({
    where: { ...rangeWhere, responseTime: { gt: opts.thresholdSeconds } },
  });
  return {
    thresholdSeconds: opts.thresholdSeconds,
    currentlyBreaching: {
      description:
        "Unresolved tickets with no helper response that are older than the threshold",
      count: breachingNowCount,
      tickets: breachingNow.map((t) => toTicketSummary(t, 160)),
    },
    historical: {
      description:
        "Tickets created in the date range whose first helper response took longer than the threshold",
      answeredTickets: answered,
      breachedTickets: slowAnsweredCount,
      breachRate: answered > 0 ? slowAnsweredCount / answered : null,
      slowest: slowAnswered.map((t) => toTicketSummary(t, 160)),
    },
  };
}

// ---- Export ----

export async function exportTickets(
  actor: Actor,
  opts: {
    programId?: string;
    oldest: Date;
    newest: Date;
    statuses?: StatusName[];
    includeReplies: boolean;
    cursor?: string;
    limit: number;
  },
) {
  const readable = await readableProgramIds(actor);
  const requested = scopeProgramId(opts.programId);
  if (requested && !readable.includes(requested))
    throw new ServiceError("unauthorized");
  const programIds = requested ? [requested] : readable;
  const rows = await prisma.ticket.findMany({
    where: {
      programId: { in: programIds },
      dateCreated: { gte: opts.oldest, lte: opts.newest },
      ...(opts.statuses?.length
        ? { status: { in: opts.statuses.map(statusNumber) } }
        : {}),
    },
    include: {
      slackUser: { select: { id: true, username: true } },
      program: { select: { id: true, name: true } },
      tag: { select: { name: true } },
      assignees: { select: { username: true } },
      replies: {
        orderBy: { dateCreated: "asc" },
        // take 0 skips loading replies while keeping the result type simple
        take: opts.includeReplies ? undefined : 0,
        include: {
          slackUser: {
            select: {
              id: true,
              username: true,
              isBot: true,
              programs: { select: { id: true } },
            },
          },
        },
      },
    },
    orderBy: [{ dateCreated: "asc" }, { id: "asc" }],
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    take: opts.limit + 1,
  });
  const page = rows.slice(0, opts.limit);
  return {
    nextCursor: rows.length > opts.limit ? page[page.length - 1].id : null,
    tickets: page.map((t) => ({
      id: t.id,
      programId: t.programId,
      programName: t.program.name,
      status: statusName(t.status),
      createdAt: t.dateCreated.toISOString(),
      author: t.slackUser.username,
      tags: t.tag.map((g) => g.name),
      assignees: t.assignees.map((a) => a.username),
      firstResponseSeconds: t.responseTime || null,
      resolveSeconds: t.resolveTime || null,
      message: t.message,
      replies: opts.includeReplies
        ? t.replies.map((r) => ({
            author: r.slackUser.username,
            role: r.slackUser.isBot
              ? "bot"
              : r.slackUser.id === t.slackUserId
                ? "requester"
                : r.slackUser.programs.some((p) => p.id === t.programId)
                  ? "helper"
                  : "other",
            createdAt: r.dateCreated.toISOString(),
            message: r.message,
          }))
        : undefined,
    })),
  };
}

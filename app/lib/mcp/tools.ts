import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { prisma } from "../prisma";
import { ServiceError } from "../services/actor";
import * as queries from "../services/queries";
import * as stats from "../services/stats";
import * as tickets from "../services/tickets";
import {
  type ToolContext,
  actorFromContext,
  describeRange,
  parseRange,
  programIdSchema,
  rangeSchema,
  readScope,
  run,
  statusSchema,
} from "./helpers";

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

async function ticketProgramId(ticketId: string) {
  const t = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!t) throw new ServiceError("Ticket not found");
  return t.programId;
}

const macroNames = tickets.RESOLVE_MACROS.map((m) => m.label.toLowerCase());

export function registerTools(server: McpServer) {
  // ---------------------------------------------------------------- context

  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description:
        "Shows the signed-in Unified Help user, their linked Slack user, and the programs they help with or organize. Call this first to learn what you can act on.",
      annotations: READ,
    },
    async (ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const programs = await queries.listPrograms(actor);
        const slackLinked = await prisma.account.count({
          where: { userId: actor.userId, providerId: "slack" },
        });
        return {
          name: actor.name,
          slackUserId: actor.slackId,
          isAdmin: actor.isAdmin,
          slackLinkedForReplies: slackLinked > 0,
          helperOf: programs
            .filter((p) => p.youAreHelper)
            .map((p) => ({ id: p.id, name: p.name, canReplyViaMcp: p.canReplyViaMcp })),
          organizerOf: programs
            .filter((p) => p.youAreOrganizer)
            .map((p) => ({ id: p.id, name: p.name })),
        };
      }),
  );

  server.registerTool(
    "list_programs",
    {
      title: "List programs",
      description:
        "Lists every help program (Slack help channel) tracked by Unified Help with ticket counts and your access to each.",
      annotations: READ,
    },
    async (ctx: ToolContext) =>
      run(async () => queries.listPrograms(await actorFromContext(ctx))),
  );

  server.registerTool(
    "get_program",
    {
      title: "Get program",
      description:
        "Details of one program: settings that affect what you can do (replying, resolving, managed mode), its tags, helpers, organizers and point of contact.",
      inputSchema: z.object({ programId: z.string() }),
      annotations: READ,
    },
    async ({ programId }, ctx: ToolContext) =>
      run(async () =>
        queries.getProgramDetail(await actorFromContext(ctx), programId),
      ),
  );

  server.registerTool(
    "search_users",
    {
      title: "Search Slack users",
      description:
        "Finds Slack users known to Unified Help by username or Slack ID, optionally only helpers of one program.",
      inputSchema: z.object({
        query: z.string().min(1),
        programId: z.string().optional().describe("Only return helpers of this program."),
      }),
      annotations: READ,
    },
    async ({ query, programId }, ctx: ToolContext) =>
      run(async () => {
        const allowed = await readScope(await actorFromContext(ctx), programId);
        return queries.searchUsers(query, allowed, programId);
      }),
  );

  // ---------------------------------------------------------------- tickets

  server.registerTool(
    "list_tickets",
    {
      title: "List tickets",
      description:
        'Lists tickets with filters and paging. `view` matches the ticket tabs: "needs_reply" is unresolved tickets whose latest human message isn\'t from a helper, "mine" is your unresolved assigned tickets, "unassigned" is unresolved tickets nobody is assigned to. Previews are truncated; use get_ticket for the full thread.',
      inputSchema: z.object({
        programId: programIdSchema.optional(),
        view: z.enum(["all", "mine", "unassigned", "needs_reply"]).optional(),
        statuses: z.array(statusSchema).optional(),
        assigneeId: z.string().optional().describe("Slack user ID of an assignee."),
        authorId: z.string().optional().describe("Slack user ID of the person who asked."),
        tagIds: z.array(z.string()).optional(),
        text: z.string().optional().describe("Only tickets whose question contains this text."),
        createdAfter: z.string().optional().describe("ISO 8601 date."),
        createdBefore: z.string().optional().describe("ISO 8601 date."),
        sort: z.enum(["oldest", "newest", "slowest_response", "slowest_resolve"]).optional(),
        limit: z.number().int().min(1).max(100).optional().describe("Default 25."),
        offset: z.number().int().min(0).optional(),
      }),
      annotations: READ,
    },
    async (input, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const date = (s?: string) => {
          if (!s) return undefined;
          const d = new Date(s);
          if (Number.isNaN(d.getTime())) throw new ServiceError(`Invalid date: ${s}`);
          return d;
        };
        return queries.listTickets(actor, {
          ...input,
          allowedProgramIds: await readScope(actor, input.programId),
          createdAfter: date(input.createdAfter),
          createdBefore: date(input.createdBefore),
          limit: input.limit ?? 25,
          offset: input.offset ?? 0,
        });
      }),
  );

  server.registerTool(
    "get_ticket",
    {
      title: "Get ticket",
      description:
        "The full ticket: the question, every reply in order (each marked requester, helper, bot or other), assignees, tags, timings, links, and internal notes when you're a helper of its program.",
      inputSchema: z.object({
        ticketId: z.string(),
        includeInternalNotes: z.boolean().optional().describe("Default true."),
      }),
      annotations: READ,
    },
    async ({ ticketId, includeInternalNotes }, ctx: ToolContext) =>
      run(async () =>
        queries.getTicketDetail(
          await actorFromContext(ctx),
          ticketId,
          includeInternalNotes ?? true,
        ),
      ),
  );

  server.registerTool(
    "search_tickets",
    {
      title: "Search tickets",
      description:
        "Case-insensitive text search over ticket questions (and optionally replies). Also matches an exact ticket ID or Slack message timestamp.",
      inputSchema: z.object({
        query: z.string().min(1),
        programId: programIdSchema.optional(),
        statuses: z.array(statusSchema).optional(),
        includeReplies: z.boolean().optional().describe("Also search reply text. Default true."),
        limit: z.number().int().min(1).max(50).optional().describe("Default 20."),
      }),
      annotations: READ,
    },
    async (input, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        return queries.searchTickets({
          ...input,
          allowedProgramIds: await readScope(actor, input.programId),
          includeReplies: input.includeReplies ?? true,
          limit: input.limit ?? 20,
        });
      }),
  );

  server.registerTool(
    "find_similar_resolved_tickets",
    {
      title: "Find similar resolved tickets",
      description:
        "Finds resolved tickets that share keywords with a question, returning the helpers' replies. Use it to ground answers in how the team answered before. Pass `ticketId` to use that ticket's question.",
      inputSchema: z.object({
        ticketId: z.string().optional(),
        text: z.string().optional().describe("Question text, when not using ticketId."),
        programId: programIdSchema.optional().describe("Defaults to the ticket's program when ticketId is given."),
        limit: z.number().int().min(1).max(20).optional().describe("Default 5."),
      }),
      annotations: READ,
    },
    async ({ ticketId, text, programId, limit }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        let question = text ?? "";
        let program = programId;
        if (ticketId) {
          const t = await prisma.ticket.findUnique({
            where: { id: ticketId },
            select: { message: true, programId: true },
          });
          if (!t) throw new ServiceError("Ticket not found");
          question = `${t.message} ${question}`;
          program ??= t.programId;
        }
        const allowedProgramIds = await readScope(actor, program);
        if (!question.trim()) throw new ServiceError("Give a ticketId or text");
        return queries.findSimilarResolvedTickets({
          text: question,
          programId: program,
          excludeTicketId: ticketId,
          limit: limit ?? 5,
          allowedProgramIds,
        });
      }),
  );

  // ------------------------------------------------------- ticket handling
  server.registerTool(
    "reply_to_ticket",
    {
      title: "Reply to ticket",
      description:
        "Posts a reply in the ticket's Slack thread as YOU (the signed-in user), exactly like replying in Unified Help: it assigns you to the ticket if you're a helper and counts toward your stats. Uses Slack mrkdwn. The program must allow MCP replies, and its disclosure text, if any, is appended automatically. Only send replies the user has approved.",
      inputSchema: z.object({
        ticketId: z.string(),
        message: z.string().min(1).max(3500),
      }),
      annotations: WRITE,
    },
    async ({ ticketId, message }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const programId = await ticketProgramId(ticketId);
        const result = await tickets.replyToTicket(actor, ticketId, programId, message);
        return { posted: true, ...result };
      }),
  );
  server.registerTool(
    "resolve_ticket",
    {
      title: "Resolve ticket",
      description: `Marks a ticket resolved and posts the resolution notice in its thread. The program must allow resolving through Unified Help and allow resolving through AI clients. Managed programs can resolve with a macro, which also posts a canned message: ${tickets.RESOLVE_MACROS.map((m) => `"${m.label.toLowerCase()}"`).join(", ")}.`,
      inputSchema: z.object({
        ticketId: z.string(),
        macro: z
          .enum(macroNames as [string, ...string[]])
          .optional()
          .describe("Managed programs only."),
      }),
      annotations: WRITE,
    },
    async ({ ticketId, macro }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        if (macro) {
          await tickets.resolveTicketWithMacro(actor, ticketId, macroNames.indexOf(macro));
          return { resolved: true, macro, note: "Managed resolution may take a moment to show up." };
        }
        await tickets.resolveTicket(actor, ticketId);
        return { resolved: true };
      }),
  );

  server.registerTool(
    "reopen_ticket",
    {
      title: "Reopen ticket",
      description:
        "Reopens a resolved ticket and posts a notice in its thread. The program must allow resolving through Unified Help and allow resolving through AI clients.",
      inputSchema: z.object({ ticketId: z.string() }),
      annotations: WRITE,
    },
    async ({ ticketId }, ctx: ToolContext) =>
      run(async () => {
        await tickets.reopenTicket(await actorFromContext(ctx), ticketId);
        return { reopened: true };
      }),
  );
  server.registerTool(
    "assign_ticket",
    {
      title: "Assign ticket",
      description:
        "Assigns a helper to a ticket in a managed program. The helper gets a Slack DM unless it's you.",
      inputSchema: z.object({
        ticketId: z.string(),
        helperSlackId: z.string().describe("Slack user ID of a helper in the ticket's program."),
      }),
      annotations: WRITE,
    },
    async ({ ticketId, helperSlackId }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        await tickets.assignTicketToHelper(actor, ticketId, await ticketProgramId(ticketId), helperSlackId);
        return { assigned: helperSlackId };
      }),
  );

  server.registerTool(
    "unassign_ticket",
    {
      title: "Unassign ticket",
      description: "Removes an assignee from a ticket in a managed program.",
      inputSchema: z.object({
        ticketId: z.string(),
        slackUserId: z.string(),
      }),
      annotations: { ...WRITE, openWorldHint: false },
    },
    async ({ ticketId, slackUserId }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        await tickets.unassignTicketUser(actor, ticketId, await ticketProgramId(ticketId), slackUserId);
        return { unassigned: slackUserId };
      }),
  );

  server.registerTool(
    "add_internal_note",
    {
      title: "Add internal note",
      description:
        "Adds a note visible only to the program's helpers in Unified Help. Nothing is posted to Slack.",
      inputSchema: z.object({
        ticketId: z.string(),
        note: z.string().min(1).max(5000),
      }),
      annotations: { ...WRITE, openWorldHint: false },
    },
    async ({ ticketId, note }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const n = await tickets.postINote(actor, ticketId, await ticketProgramId(ticketId), note);
        return { noteId: n.id };
      }),
  );

  // ------------------------------------------------- ticket organization

  server.registerTool(
    "create_tag",
    {
      title: "Create tag",
      description: "Creates a tag in a program. Needs organizer access.",
      inputSchema: z.object({ programId: z.string(), name: z.string().min(1).max(100) }),
      annotations: { ...WRITE, openWorldHint: false },
    },
    async ({ programId, name }, ctx: ToolContext) =>
      run(async () => {
        const tag = await tickets.createTag(await actorFromContext(ctx), name, programId);
        return { tagId: tag.id, name: tag.name };
      }),
  );

  server.registerTool(
    "delete_tag",
    {
      title: "Delete tag",
      description: "Deletes a tag from a program and removes it from every ticket. Needs organizer access.",
      inputSchema: z.object({ programId: z.string(), tagId: z.string() }),
      annotations: DESTRUCTIVE,
    },
    async ({ programId, tagId }, ctx: ToolContext) =>
      run(async () => {
        await tickets.deleteTag(await actorFromContext(ctx), tagId, programId);
        return { deleted: tagId };
      }),
  );

  server.registerTool(
    "tag_ticket",
    {
      title: "Tag ticket",
      description: "Adds one of the program's tags to a ticket (see get_ticket's availableTags).",
      inputSchema: z.object({ ticketId: z.string(), tagId: z.string() }),
      annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    },
    async ({ ticketId, tagId }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        await tickets.connectTag(actor, tagId, ticketId, await ticketProgramId(ticketId));
        return { tagged: true };
      }),
  );

  server.registerTool(
    "untag_ticket",
    {
      title: "Untag ticket",
      description: "Removes a tag from a ticket.",
      inputSchema: z.object({ ticketId: z.string(), tagId: z.string() }),
      annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    },
    async ({ ticketId, tagId }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        await tickets.disconnectTag(actor, tagId, ticketId, await ticketProgramId(ticketId));
        return { untagged: true };
      }),
  );
/*
  server.registerTool(
    "refresh_ticket_thread",
    {
      title: "Refresh ticket thread",
      description:
        "Asks the scraper to re-read the ticket's Slack thread so missing replies show up. Needs helper access.",
      inputSchema: z.object({ ticketId: z.string() }),
      annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    },
    async ({ ticketId }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        await tickets.indexThread(actor, ticketId, await ticketProgramId(ticketId));
        return { queued: true };
      }),
  );

  server.registerTool(
    "reindex_ticket",
    {
      title: "Reindex ticket",
      description: "Fully reindexes a ticket from Slack, rebuilding its stored data. Admins only.",
      inputSchema: z.object({ ticketId: z.string() }),
      annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    },
    async ({ ticketId }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        await tickets.reindexTicket(actor, ticketId, await ticketProgramId(ticketId));
        return { reindexed: true };
      }),
  );

  server.registerTool(
    "delete_ticket",
    {
      title: "Delete ticket",
      description:
        "Permanently deletes a ticket and its stored replies and notes from Unified Help (the Slack thread is untouched). Admins only. Confirm with the user first.",
      inputSchema: z.object({ ticketId: z.string() }),
      annotations: DESTRUCTIVE,
    },
    async ({ ticketId }, ctx: ToolContext) =>
      run(async () => {
        await tickets.deleteTicket(await actorFromContext(ctx), ticketId);
        return { deleted: ticketId };
      }),
  );
*/
  // ------------------------------------------------------------- stats

  server.registerTool(
    "program_stats",
    {
      title: "Program stats",
      description:
        'Headline numbers for a program (or "all") over a date range: ticket counts by status, unanswered tickets, first-response ("hang") time and resolve time (seconds, average and median), and when helpers reply by weekday and hour (UTC).',
      inputSchema: z.object({ programId: programIdSchema, ...rangeSchema }),
      annotations: READ,
    },
    async ({ programId, ...range }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const allowed = await readScope(actor, programId);
        const { oldest, newest } = parseRange(range);
        const [counts, hang, resolve, activity] = await Promise.all([
          stats.getStatusCounts(programId, oldest, newest, actor.slackId, allowed),
          stats.getHangTime(programId, oldest, newest, allowed),
          stats.getResolveTime(programId, oldest, newest, allowed),
          stats.getProgramReplyActivity(programId, oldest, newest, allowed),
        ]);
        return {
          programId,
          range: describeRange(oldest, newest),
          tickets: counts,
          firstResponseSeconds: hang,
          resolveSeconds: resolve,
          replyActivity: {
            averageTicketsRepliedToByWeekday: activity.byWeekday,
            averageTicketsRepliedToByHourUtc: activity.byHour,
          },
        };
      }),
  );

  server.registerTool(
    "global_stats",
    {
      title: "Global stats",
      description:
        "Totals across the programs you help with (programs, tickets, replies, helpers) plus each of those programs' ticket counts by status over a date range.",
      inputSchema: z.object(rangeSchema),
      annotations: READ,
    },
    async (range, ctx: ToolContext) =>
      run(async () => {
        const allowed = await readScope(await actorFromContext(ctx));
        const { oldest, newest } = parseRange(range);
        const [totals, distribution] = await Promise.all([
          stats.getScopedTotals(allowed),
          stats.getProgramTicketDistribution(oldest, newest, allowed),
        ]);
        return {
          allTimeTotals: totals,
          range: describeRange(oldest, newest),
          ticketsByProgram: distribution.map((d) => ({
            programId: d.programId,
            name: d.name,
            tickets: d.tickets,
            open: d.open,
            assigned: d.assigned,
            resolved: d.resolved,
          })),
        };
      }),
  );

  server.registerTool(
    "leaderboard",
    {
      title: "Helper leaderboard",
      description:
        "Helpers of a program (or \"all\") ranked by tickets resolved over a date range, with assigned counts.",
      inputSchema: z.object({
        programId: programIdSchema,
        ...rangeSchema,
        limit: z.number().int().min(1).max(200).optional().describe("Default 25."),
      }),
      annotations: READ,
    },
    async ({ programId, limit, ...range }, ctx: ToolContext) =>
      run(async () => {
        const allowed = await readScope(await actorFromContext(ctx), programId);
        const { oldest, newest } = parseRange(range);
        const users = await stats.getResolvedTicketsCount(programId, oldest, newest, allowed);
        return {
          range: describeRange(oldest, newest),
          helpers: users
            .filter((u) => !u.isBot)
            .map((u) => ({
              slackUserId: u.id,
              username: u.username,
              resolved: u._count.resolvedTickets,
              assigned: u._count.assignedTickets,
            }))
            .sort((a, b) => b.resolved - a.resolved || b.assigned - a.assigned)
            .slice(0, limit ?? 25),
        };
      }),
  );

  server.registerTool(
    "user_stats",
    {
      title: "User stats",
      description:
        "One Slack user's helping stats: programs they help, replies, tickets resolved, first-response and resolve times, and when they usually reply. Optionally limited to one program.",
      inputSchema: z.object({
        slackUserId: z.string(),
        programId: z.string().optional(),
        ...rangeSchema,
      }),
      annotations: READ,
    },
    async ({ slackUserId, programId, ...range }, ctx: ToolContext) =>
      run(async () => {
        const allowed = await readScope(await actorFromContext(ctx), programId);
        const { oldest, newest } = parseRange(range);
        const user = await prisma.slackUser.findUnique({
          where: { id: slackUserId },
          select: {
            id: true,
            username: true,
            isBot: true,
            programs: {
              where: { id: { in: allowed } },
              select: { id: true, name: true },
            },
          },
        });
        if (!user) throw new ServiceError("Slack user not found");
        const scope = stats.programScope(programId, allowed);
        const [asked, replies, resolvedAllTime, firstResponse, resolve, activity] =
          await Promise.all([
            prisma.ticket.count({ where: { slackUserId, programId: scope } }),
            stats.getUserRepliesCount(slackUserId, programId, allowed),
            stats.getAllAssignedAndResolvedTicketsCount(slackUserId, programId, allowed),
            stats.getUserFirstResponseTime(slackUserId, oldest, newest, programId, allowed),
            stats.getUserResolveTime(slackUserId, oldest, newest, programId, allowed),
            stats.getUserAnswerActivity(slackUserId, programId, allowed),
          ]);
        return {
          user: { id: user.id, username: user.username, isBot: user.isBot },
          helperOf: user.programs,
          ticketsAsked: asked,
          allTime: { replies, ticketsResolvedWhileAssigned: resolvedAllTime },
          range: describeRange(oldest, newest),
          firstResponseSeconds: firstResponse,
          resolveSeconds: resolve,
          replyActivity: {
            averageTicketsRepliedToByWeekday: activity.byWeekday,
            averageTicketsRepliedToByHourUtc: activity.byHour,
          },
        };
      }),
  );

  server.registerTool(
    "ticket_timeseries",
    {
      title: "Ticket trends",
      description:
        "Trends per day, week or month: tickets created and resolved, helper replies, and average/median first-response and resolve times (seconds). Compare programs with `programIds` plus splitByProgram.",
      inputSchema: z.object({
        programIds: z.array(z.string()).optional().describe("Omit for all programs."),
        interval: z.enum(["day", "week", "month"]).optional().describe("Default week."),
        splitByProgram: z.boolean().optional().describe("One series per program. Default false."),
        ...rangeSchema,
      }),
      annotations: READ,
    },
    async ({ programIds, interval, splitByProgram, ...range }, ctx: ToolContext) =>
      run(async () => {
        const allowed = await readScope(await actorFromContext(ctx));
        const { oldest, newest } = parseRange({ days: 90, ...range });
        const iv = interval ?? "week";
        const maxBuckets = 400;
        const bucketDays = iv === "day" ? 1 : iv === "week" ? 7 : 30;
        if ((newest.getTime() - oldest.getTime()) / 86400000 / bucketDays > maxBuckets)
          throw new ServiceError("Range too long for this interval; use a coarser interval");
        return {
          interval: iv,
          range: describeRange(oldest, newest),
          series: await stats.getTicketTimeseries({
            programIds,
            allowed,
            oldest,
            newest,
            interval: iv,
            splitByProgram: splitByProgram ?? false,
          }),
        };
      }),
  );

  server.registerTool(
    "backlog_overview",
    {
      title: "Backlog overview",
      description:
        "The current unresolved queue of a program (or all): counts that need a reply, are unanswered or unassigned, how old they are, a per-program breakdown, and the oldest tickets waiting.",
      inputSchema: z.object({
        programId: programIdSchema.optional(),
        oldestLimit: z.number().int().min(0).max(50).optional().describe("How many oldest tickets to list. Default 10."),
      }),
      annotations: READ,
    },
    async ({ programId, oldestLimit }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        return queries.getBacklogOverview({
          programId,
          oldestLimit: oldestLimit ?? 10,
          allowedProgramIds: await readScope(actor, programId),
        });
      }),
  );

  server.registerTool(
    "sla_report",
    {
      title: "Response-time SLA report",
      description:
        "Checks a first-response target: unresolved tickets still waiting longer than the threshold, and how often tickets in the date range took longer than it.",
      inputSchema: z.object({
        programId: programIdSchema.optional(),
        thresholdMinutes: z.number().min(1).describe("First-response target in minutes, e.g. 240 for 4 hours."),
        limit: z.number().int().min(1).max(50).optional().describe("Tickets listed per section. Default 10."),
        ...rangeSchema,
      }),
      annotations: READ,
    },
    async ({ programId, thresholdMinutes, limit, ...range }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const { oldest, newest } = parseRange(range);
        return {
          range: describeRange(oldest, newest),
          ...(await queries.getSlaReport({
            programId,
            thresholdSeconds: Math.round(thresholdMinutes * 60),
            oldest,
            newest,
            limit: limit ?? 10,
            allowedProgramIds: await readScope(actor, programId),
          })),
        };
      }),
  );

  server.registerTool(
    "tag_breakdown",
    {
      title: "Tag breakdown",
      description:
        "Ticket counts by status and response/resolve times for each of a program's tags over a date range, plus how many tickets are untagged.",
      inputSchema: z.object({ programId: z.string(), ...rangeSchema }),
      annotations: READ,
    },
    async ({ programId, ...range }, ctx: ToolContext) =>
      run(async () => {
        const allowed = await readScope(await actorFromContext(ctx), programId);
        if (!allowed.includes(programId)) throw new ServiceError("unauthorized");
        const { oldest, newest } = parseRange(range);
        return {
          range: describeRange(oldest, newest),
          ...(await stats.getTagBreakdown(programId, oldest, newest)),
        };
      }),
  );

  server.registerTool(
    "export_tickets",
    {
      title: "Export tickets",
      description:
        "Bulk export of tickets from the programs you help with, with full question text and (optionally) every reply, oldest first, for analysis such as finding common questions or writing FAQs. Page with `cursor` from the previous response's nextCursor.",
      inputSchema: z.object({
        programId: programIdSchema.optional(),
        statuses: z.array(statusSchema).optional(),
        includeReplies: z.boolean().optional().describe("Default true."),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional().describe("Tickets per page. Default 25."),
        ...rangeSchema,
      }),
      annotations: READ,
    },
    async ({ programId, statuses, includeReplies, cursor, limit, ...range }, ctx: ToolContext) =>
      run(async () => {
        const actor = await actorFromContext(ctx);
        const { oldest, newest } = parseRange(range);
        return {
          range: describeRange(oldest, newest),
          ...(await queries.exportTickets(actor, {
            programId,
            oldest,
            newest,
            statuses,
            includeReplies: includeReplies ?? true,
            cursor,
            limit: limit ?? 25,
          })),
        };
      }),
  );
}

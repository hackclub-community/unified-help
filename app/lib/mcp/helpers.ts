import { z } from "zod";
import { type Actor, ServiceError, getActorByUserId } from "../services/actor";
import * as queries from "../services/queries";

// The tool callback context we rely on: the verified OAuth token from
// withMcpAuth, whose `extra.userId` is the Unified Help user.
export type ToolContext = {
  http?: { authInfo?: { extra?: Record<string, unknown> } };
};

export async function actorFromContext(ctx: ToolContext): Promise<Actor> {
  const userId = ctx.http?.authInfo?.extra?.["userId"];
  if (typeof userId !== "string") throw new ServiceError("unauthenticated");
  const actor = await getActorByUserId(userId, "mcp");
  if (!actor) throw new ServiceError("unauthenticated");
  return actor;
}

// The programs this caller helps with. MCP reads only cover these, so every
// read tool passes the list down. Asking for one specific program outside it
// is refused; "all" or no program means every helped program.
export async function readScope(actor: Actor, programId?: string) {
  const helped = await queries.readableProgramIds(actor);
  if (programId && programId !== "all" && !helped.includes(programId))
    throw new ServiceError("unauthorized");
  return helped;
}

// Friendlier text for the error codes the services throw.
const ERROR_HINTS: Record<string, string> = {
  unauthorized:
    "You don't have permission for this. MCP reads only cover programs you help with (admins can read every program). Ticket actions need you to be a helper of the ticket's program; tag management needs an organizer; reindexing and deleting need an admin.",
  unauthenticated:
    "Your Unified Help account isn't linked to a Slack user. Sign in to Unified Help in a browser and try again.",
  SLACK_NOT_LINKED:
    "Replying needs your Slack account linked to Unified Help. Link it from your profile page in Unified Help, then try again.",
  SLACK_TOKEN_INVALID:
    "Your linked Slack token is no longer valid. Re-link Slack from your profile page in Unified Help.",
  PARENT_MESSAGE_DELETED:
    "The ticket's original Slack message was deleted, so nothing can be posted to its thread.",
  SCRAPER_OFFLINE: "The Unified Help scraper is offline. Try again later.",
};

export function errorResult(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [
      { type: "text" as const, text: ERROR_HINTS[message] ?? message },
    ],
  };
}

export function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }],
  };
}

// Runs a tool body, turning thrown errors into MCP error results. Unexpected
// errors are logged and not echoed back in full.
export async function run<T>(fn: () => Promise<T>) {
  try {
    return jsonResult(await fn());
  } catch (e) {
    if (e instanceof ServiceError) return errorResult(e);
    if (e instanceof Error && e.message in ERROR_HINTS) return errorResult(e);
    console.error("MCP tool error:", e);
    return errorResult("Something went wrong. Try again later.");
  }
}

// ---- Shared schemas ----

export const programIdSchema = z
  .string()
  .describe("Program ID (from list_programs). Use \"all\" for every program.");

export const statusSchema = z.enum(["open", "assigned", "resolved"]);

export const rangeSchema = {
  since: z
    .string()
    .optional()
    .describe("Start of the date range, ISO 8601 (e.g. 2026-12-01). Defaults to `days` ago."),
  until: z
    .string()
    .optional()
    .describe("End of the date range, ISO 8601. Defaults to now."),
  days: z
    .number()
    .int()
    .min(1)
    .max(3650)
    .optional()
    .describe("Length of the range in days when `since` isn't given. Defaults to 30."),
};

export function parseRange(input: {
  since?: string;
  until?: string;
  days?: number;
}) {
  const newest = input.until ? new Date(input.until) : new Date();
  if (Number.isNaN(newest.getTime())) throw new ServiceError("Invalid `until` date");
  const oldest = input.since
    ? new Date(input.since)
    : new Date(newest.getTime() - (input.days ?? 30) * 86400000);
  if (Number.isNaN(oldest.getTime())) throw new ServiceError("Invalid `since` date");
  if (oldest > newest) throw new ServiceError("`since` is after `until`");
  return { oldest, newest };
}

export function describeRange(oldest: Date, newest: Date) {
  return { since: oldest.toISOString(), until: newest.toISOString() };
}

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

function userMessage(text: string) {
  return {
    messages: [
      { role: "user" as const, content: { type: "text" as const, text } },
    ],
  };
}

export function registerPrompts(server: McpServer) {
  server.registerPrompt(
    "triage_queue",
    {
      title: "Triage my queue",
      description:
        "Work through the tickets that need a reply in one program (or all of yours), drafting answers for approval.",
      argsSchema: z.object({
        programId: z
          .string()
          .optional()
          .describe("Program ID; leave empty for every program you help with."),
        maxTickets: z.string().optional().describe("How many tickets to handle. Default 10."),
      }),
    },
    ({ programId, maxTickets }) =>
      userMessage(
        `Help me triage my Unified Help queue${programId ? ` for program ${programId}` : ""}.

1. Call whoami to see which programs I help with and whether MCP replies are allowed there.
2. Call list_tickets with view "needs_reply"${programId ? ` and programId "${programId}"` : ""}, sort "oldest", limit ${maxTickets || "10"}. Without a program, stick to programs I'm a helper of.
3. For each ticket: call get_ticket, then find_similar_resolved_tickets with its ticketId. Draft a short, friendly reply in Slack mrkdwn grounded in how the team answered before. Say when you're unsure or the question needs a human (fraud, account or payment issues, anything personal).
4. Show me each draft with the ticket link and wait for my approval. Only call reply_to_ticket for drafts I approve, and only call resolve_ticket when I say so.
5. Finish with a summary: replied, skipped, and tickets that need someone else.`,
      ),
  );

  server.registerPrompt(
    "draft_answer",
    {
      title: "Draft an answer",
      description:
        "Draft a reply to one ticket using its thread and similar resolved tickets, without sending it.",
      argsSchema: z.object({ ticketId: z.string() }),
    },
    ({ ticketId }) =>
      userMessage(
        `Draft a reply to Unified Help ticket ${ticketId}.

Call get_ticket for the full thread and find_similar_resolved_tickets with this ticketId. Write a concise, friendly reply in Slack mrkdwn that answers the latest unanswered question, reusing the approach from similar resolved tickets where it fits. Point out anything you're unsure about. Don't post it: show me the draft and ask whether to send it with reply_to_ticket.`,
      ),
  );

  server.registerPrompt(
    "weekly_program_report",
    {
      title: "Weekly program report",
      description:
        "A report on a program's last week (or another period): volume, response times, backlog, top helpers and recurring topics.",
      argsSchema: z.object({
        programId: z.string().describe('Program ID, or "all".'),
        days: z.string().optional().describe("Period length in days. Default 7."),
      }),
    },
    ({ programId, days }) => {
      const period = days || "7";
      return userMessage(
        `Write a report on Unified Help program ${programId} for the last ${period} days.

Gather data with:
- program_stats (days: ${period}) for counts and first-response/resolve times
- program_stats for the ${period} days before that (use since/until), to compare
- ticket_timeseries (interval "day", days: ${period}) for daily volume
- backlog_overview for the current queue
- sla_report with a 240-minute threshold (days: ${period})
- leaderboard (days: ${period}) for top helpers
- tag_breakdown (days: ${period}) when the program has tags
- export_tickets (days: ${period}) to read the questions and spot recurring topics

Report: headline numbers with change from the previous period, response and resolve times as readable durations (not seconds), the backlog and oldest waiting tickets, helper shout-outs, the top recurring topics with an example ticket link each, and two or three concrete suggestions (for example FAQ entries or canned answers). Keep it skimmable.`,
      );
    },
  );
}

import type { Prisma } from "@/generated/prisma/client";

export const TICKET_TABS = ["mine", "unassigned", "all"] as const;
export type TicketTab = (typeof TICKET_TABS)[number];

// "open" means not resolved: assigned tickets are status 1, so "My work" can't use status 0 alone
export const OPEN_STATUSES = [0, 1];

export function parseTicketTab(value: string | null | undefined) {
  return TICKET_TABS.find((tab) => tab === value) ?? null;
}

// Returns the filter a locked tab applies in place of the user's own assignee/status filters.
// "all" returns null so those filters stay under the user's control.
export function getTabWhere(
  tab: TicketTab,
  slackId: string | null,
): Prisma.TicketWhereInput | null {
  if (tab === "mine") {
    return {
      status: { in: OPEN_STATUSES },
      assignees: { some: { id: { in: slackId ? [slackId] : [] } } },
    };
  }
  if (tab === "unassigned") {
    return {
      status: { in: OPEN_STATUSES },
      assignees: { none: {} },
    };
  }
  return null;
}

import { getUserAuthStatus } from "@/app/lib/data";
import { prisma } from "@/app/lib/prisma";
import { getSession } from "@/app/lib/session";
import { jsonResponse } from "@/app/lib/tools";
import { getTabWhere, type TicketTab } from "@/app/lib/ticket-tabs";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ programId: string }> },
) {
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }
  const { programId } = await params;
  const programWhere = programId !== "all" ? { programId } : {};
  const session = await getSession();
  const slackId = session?.user.slackId ?? null;

  const countTab = (tab: TicketTab) =>
    prisma.ticket.count({
      where: { ...programWhere, ...(getTabWhere(tab, slackId) ?? {}) },
    });

  const [mine, unassigned, all, signedInUser] = await Promise.all([
    countTab("mine"),
    countTab("unassigned"),
    countTab("all"),
    slackId
      ? prisma.slackUser.findUnique({
          where: { id: slackId },
          select: { id: true, username: true },
        })
      : null,
  ]);

  return jsonResponse({
    counts: { mine, unassigned, all },
    signedInUser,
  });
}

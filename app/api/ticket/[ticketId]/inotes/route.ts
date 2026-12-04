import { type NextRequest } from "next/server";
import { getINotes, getTicket, getUserAuthStatus, isHelper } from "@/app/lib/data";
import { jsonResponse } from "@/app/lib/tools";

interface INotesRouteContext {
  params: Promise<{ ticketId: string }>;
}

export async function GET(_req: NextRequest, ctx: INotesRouteContext) {
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }

  const { ticketId } = await ctx.params;
  const ticket = await getTicket(ticketId);

  if (!ticket) {
    return jsonResponse({ status: "Not found" }, { status: 404 });
  }

  if (!(await isHelper(ticket.program.id))) {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }

  const inotes = await getINotes(ticketId, ticket.programId);

  return jsonResponse(inotes);
}

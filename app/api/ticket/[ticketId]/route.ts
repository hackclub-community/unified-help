import { type NextRequest } from "next/server";
import { getUserAuthStatus } from "@/app/lib/data";
import { getTicketWithResolvers } from "@/app/lib/ticket-details";
import { jsonResponse } from "@/app/lib/tools";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/ticket/[ticketId]">,
) {
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }
  const { ticketId } = await ctx.params;

  const ticket = await getTicketWithResolvers(ticketId);

  if (!ticket)
    return jsonResponse({ status: "Not found" }, { status: 404 });

  return jsonResponse(ticket);
}

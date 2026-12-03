import TicketUI from "@/app/ui/ticket";
import Loading from "@/app/ui/loading";
import { cache, Suspense } from "react";
import { Metadata } from "next";
import { getSlackUser, isHelper, getINotes, isSlackAuthenticated, isAdmin } from "@/app/lib/data";
import { getShortTitle } from "@/app/lib/tools";
import { getTicketWithResolvers } from "@/app/lib/ticket-details";
import { getSession } from "@/app/lib/session";
import { notFound } from "next/navigation";
import { INoteWithSlackUser } from "@/app/lib/types";
import NotLoggedIn from "@/app/ui/not-logged-in";

const getTicketCached = cache(async (ticketId: string) => {
  return await getTicketWithResolvers(ticketId);
});
export async function generateMetadata({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}): Promise<Metadata> {
  const { ticketId } = await params;
  let ticket;
  try {
    ticket = await getTicketCached(ticketId);
  } catch {
    return {
      title: "View ticket",
    };
  }
  return {
    title: `${ticket ? (getShortTitle(ticket.message).length > 0 ? getShortTitle(ticket.message) : "View ticket") : "View ticket"} | ${ticket ? ticket.program.name : ""}`,
    description: ticket
      ? ticket.message
      : "View this ticket from Unified Help.",
  };
}
export default async function ThreadUI({
  params,
}: {
  params: Promise<{ ticketId: string; programId: string }>;
}) {
  const { ticketId, programId } = await params;

  const session = await getSession();
  if (!session) return <NotLoggedIn />;

  const [user, ticket] = await Promise.all([
    session.user.slackId ? getSlackUser(session.user.slackId) : null,
    getTicketCached(ticketId),
  ]);
  if (ticket) {
    const [helper, admin, slackAuthenticated] = await Promise.all([
      isHelper(ticket.program.id),
      isAdmin(),
      isSlackAuthenticated(),
    ]);
    let inotes: INoteWithSlackUser[] = [];
    if (helper) {
      inotes = await getINotes(ticketId, ticket.programId);
    }
    return (
      <Suspense fallback={<Loading />}>
        <TicketUI
          id={ticketId}
          programId={programId}
          isHelper={helper}
          signedInUser={user}
          inotes={inotes}
          allowReply={ticket.program.allowReply}
          slackAuthenticated={slackAuthenticated}
          isAdmin={admin}
          initialTicket={JSON.parse(JSON.stringify(ticket))}
        />
      </Suspense>
    );
  } else {
    notFound();
  }
}

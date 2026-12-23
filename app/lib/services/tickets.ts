// Ticket-handling logic shared by the web server actions and the MCP server.
// Every function takes the acting user explicitly instead of reading cookies.
import { auth } from "../auth";
import { MANAGED_PROGRAM_MACROS } from "../constants";
import { prisma } from "../prisma";
import { buildScraperUrl } from "../scraper";
import {
  isParentMessageDeleted,
  postMessageAsResolver,
  replyAsUser,
  sendAssignmentDM,
} from "../slack";
import {
  type Actor,
  ServiceError,
  requireAdmin,
  requireHelper,
  requireOrg,
  requireSlackId,
} from "./actor";

// Macros a managed program can resolve with. The scraper indexes into this
// exact list, so its order must stay in step with the ticket UI's dropdown.
export const RESOLVE_MACROS = MANAGED_PROGRAM_MACROS.filter(
  (m) => m.action === "resolve" && m.macro !== "?resolve",
);

function scraperHeaders() {
  return {
    "Content-type": "application/json",
    "x-api-key": process.env["SCRAPER_API_KEY"]!,
  };
}

async function getTicketInProgram(ticketId: string, programId: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { program: true, assignees: true },
  });
  if (!ticket || ticket.programId !== programId) {
    throw new ServiceError("unauthorized");
  }
  return ticket;
}

function loadTicket(ticketId: string) {
  return prisma.ticket.findUnique({
    where: { id: ticketId },
    include: {
      _count: { select: { assignees: true } },
      program: true,
    },
  });
}

function requireMcpResolveAllowed(
  actor: Actor,
  program: { allowMcpResolve: boolean },
) {
  if (actor.via === "mcp" && !program.allowMcpResolve)
    throw new ServiceError(
      "This program does not allow resolving or reopening through AI clients (MCP). A program organizer can enable it in the program's settings.",
    );
}

export async function replyToTicket(
  actor: Actor,
  ticketId: string,
  programId: string,
  message: string,
) {
  if (message.trim().length === 0) throw new ServiceError("Message is too short");

  await requireHelper(actor, programId);

  const ticket = await loadTicket(ticketId);

  if (!ticket) throw new ServiceError("No ticket");
  if (ticket.programId !== programId) throw new ServiceError("unauthorized");
  if (!ticket.program.allowReply)
    throw new ServiceError("Program has disabled replying");

  let text = message;
  if (actor.via === "mcp") {
    if (!ticket.program.allowMcpReplies) {
      throw new ServiceError(
        "This program does not allow replies through the MCP server. A program organizer can enable it in the program's settings.",
      );
    }
    const disclosure = ticket.program.mcpDisclosure.trim();
    if (disclosure.length > 0) text = `${message}\n\n${disclosure}`;
  }

  if (
    await isParentMessageDeleted(ticket.messageId, ticket.program.channelId)
  ) {
    throw new ServiceError("PARENT_MESSAGE_DELETED");
  }

  return await postAsHelper(actor, ticketId, text);
}

// Posts a message to a ticket's thread as the helper and records it as their
// reply. Callers check their own permissions first.
async function postAsHelper(actor: Actor, ticketId: string, text: string) {
  const slackId = requireSlackId(actor);

  // Server-side lookup by user ID, so this works with or without a cookie session.
  const tokenRes = await auth.api
    .getAccessToken({
      body: { providerId: "slack", userId: actor.userId },
    })
    .catch(() => null);
  if (!tokenRes?.accessToken) {
    throw new ServiceError("SLACK_NOT_LINKED");
  }

  let assignedFirst = false;

  let ticket = await loadTicket(ticketId);
  if (!ticket) throw new ServiceError("No ticket");
  const programId = ticket.programId;

  let r = await prisma.reply.create({
    data: {
      ticketId: ticketId,
      slackUserId: slackId,
      message: text,
      dateCreated: new Date(),
    },
    include: {
      slackUser: { include: { programs: true } },
    },
  });
  if (
    r.slackUser.programs.some((p) => p.id === programId) &&
    ticket.status !== 2
  ) {
    if (ticket._count.assignees === 0) {
      // first user that responded!!
      assignedFirst = true;
      ticket = await prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          firstResponseUserId: r.slackUserId,
          assignDate: r.dateCreated,
        },
        include: {
          _count: { select: { assignees: true } },
          program: true,
        },
      });
    }
    try {
      ticket = await prisma.ticket.update({
        where: { id: ticketId },
        data: {
          assignees: { connect: [{ id: r.slackUserId }] },
          status: 1,
        },
        include: {
          _count: { select: { assignees: true } },
          program: true,
        },
      });
    } catch (e) {
      console.error("Problem assigning an assignee: ", e);
      console.error("Occurred on ticket ", ticket.id);
    }
  }

  const slackR = await replyAsUser(
    tokenRes.accessToken,
    ticket.messageId,
    ticket.program.channelId,
    text,
  );

  r = await prisma.reply.update({
    where: { id: r.id },
    data: { messageId: slackR.message?.ts },
    include: {
      slackUser: { include: { programs: true } },
    },
  });
  if (assignedFirst) {
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        responseTime: Number(r.messageId) - Number(ticket.messageId),
      },
    });
  }

  return {
    replyId: r.id,
    slackMessageTs: r.messageId,
    postedText: text,
  };
}

export async function resolveTicket(actor: Actor, ticketId: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { program: true },
  });

  if (!ticket) throw new ServiceError("No ticket");
  await requireHelper(actor, ticket.programId);
  if (!ticket.program.allowResolver)
    throw new ServiceError(
      "Program does not allow resolving through Unified Help",
    );
  requireMcpResolveAllowed(actor, ticket.program);
  const slackId = requireSlackId(actor);

  if (
    await isParentMessageDeleted(ticket.messageId, ticket.program.channelId)
  ) {
    throw new ServiceError("PARENT_MESSAGE_DELETED");
  }

  if (ticket.program.managed) {
    await fetch(
      buildScraperUrl(["api", "ticket", ticket.id, "resolve-managed"]),
      {
        method: "POST",
        body: JSON.stringify({
          ticketId: ticketId,
          messageTs: ticket.messageId,
          resolveTime: (Date.now() - Number(ticket.messageId) * 1000) / 1000,
          resolveDate: new Date(),
          actorId: actor.slackUserId,
        }),
        headers: scraperHeaders(),
      },
    );
  }
  try {
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        resolverId: slackId,
        status: 2,
      },
    });
  } catch (e) {
    console.error("Problem assigning a resolver: ", e);
    console.error("Resolver: ", slackId);
    console.error("Occurred on ticket ", ticket.id);
    throw e;
  }

  await postNotice(
    actor,
    ticket,
    "?resolve",
    `Marked as resolved by <@${slackId}>.`,
  );
}

// N+ programs take the bare command as a reply from the helper. Other programs
// get the notice from the resolver account.
async function postNotice(
  actor: Actor,
  ticket: {
    id: string;
    messageId: string;
    program: { channelId: string; nPlus: boolean };
  },
  command: string,
  intro: string,
) {
  if (ticket.program.nPlus) {
    await postAsHelper(actor, ticket.id, command);
    return;
  }
  await postMessageAsResolver(
    ticket.messageId,
    ticket.program.channelId,
    command,
    intro,
  );
}

export async function resolveTicketWithMacro(
  actor: Actor,
  ticketId: string,
  macroId: number,
) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { program: true },
  });
  if (!ticket) throw new ServiceError("No ticket");
  await requireHelper(actor, ticket.programId);
  if (!ticket.program.managed)
    throw new ServiceError("This program is not a managed program");
  if (!ticket.program.allowResolver)
    throw new ServiceError(
      "Program does not allow resolving through Unified Help",
    );
  requireMcpResolveAllowed(actor, ticket.program);
  if (!Number.isInteger(macroId) || !RESOLVE_MACROS[macroId])
    throw new ServiceError("Unknown macro");

  const resp = await fetch(
    buildScraperUrl(["api", "ticket", ticketId, "resolve-with-macro"]),
    {
      method: "POST",
      body: JSON.stringify({
        ticketId: ticketId,
        resolveTime: (Date.now() - Number(ticket.messageId) * 1000) / 1000,
        resolveDate: new Date(),
        macroId: macroId,
        threadTs: ticket.messageId,
      }),
      headers: scraperHeaders(),
    },
  );
  if (!resp.ok) throw new ServiceError("Could not resolve with macro");
}

export async function reopenTicket(actor: Actor, ticketId: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { program: true, assignees: true },
  });

  if (!ticket) throw new ServiceError("No ticket");
  await requireHelper(actor, ticket.programId);
  if (!ticket.program.allowResolver)
    throw new ServiceError(
      "Program does not allow resolving through Unified Help",
    );
  requireMcpResolveAllowed(actor, ticket.program);
  const slackId = requireSlackId(actor);

  if (
    await isParentMessageDeleted(ticket.messageId, ticket.program.channelId)
  ) {
    throw new ServiceError("PARENT_MESSAGE_DELETED");
  }

  if (ticket.program.managed) {
    await fetch(
      buildScraperUrl(["api", "ticket", ticketId, "reopen-managed"]),
      {
        method: "POST",
        body: JSON.stringify({
          ticketId: ticketId,
          actor: actor.slackUserId,
          threadTs: ticket.messageId,
        }),
        headers: scraperHeaders(),
      },
    );
    return;
  }
  try {
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        resolver: { disconnect: true },
        resolveTime: 0,
        status: ticket.assignees.length > 0 ? 1 : 0,
        resolveDate: null,
      },
    });
  } catch (e) {
    console.error("Problem reopening: ", e);
    console.error("Occurred on ticket ", ticket.id);
    throw e;
  }

  await postNotice(
    actor,
    ticket,
    "?reopen",
    `This ticket was reopened by <@${slackId}>.`,
  );
}

export async function postINote(
  actor: Actor,
  ticketId: string,
  programId: string,
  message: string,
) {
  if (message.trim().length === 0) throw new ServiceError("Note is empty");
  await requireHelper(actor, programId);
  await getTicketInProgram(ticketId, programId);
  const slackId = requireSlackId(actor);
  return await prisma.iNote.create({
    data: {
      ticketId: ticketId,
      slackUserId: slackId,
      message: message,
    },
  });
}

export async function getINotes(
  actor: Actor,
  ticketId: string,
  programId: string,
) {
  await requireHelper(actor, programId);
  await getTicketInProgram(ticketId, programId);
  return await prisma.iNote.findMany({
    where: { ticketId },
    include: { actor: true },
    orderBy: { dateCreated: "asc" },
  });
}

export async function assignTicketToHelper(
  actor: Actor,
  ticketId: string,
  programId: string,
  helperId: string,
) {
  await requireHelper(actor, programId);
  const ticket = await getTicketInProgram(ticketId, programId);
  if (!ticket.program.managed)
    throw new ServiceError("This program is not a managed program");

  const isAssignedUser = await prisma.slackUser.count({
    where: {
      id: helperId,
      programs: { some: { id: programId } },
    },
  });
  if (isAssignedUser === 0)
    throw new ServiceError("Selected user is not a helper");
  if (ticket.assignees.some((a) => a.id === helperId)) {
    return;
  }

  await prisma.ticket.update({
    where: { id: ticketId },
    data: {
      assignees: { connect: { id: helperId } },
      status: ticket.status === 0 ? 1 : ticket.status,
    },
  });

  if (actor.slackId !== helperId) {
    try {
      await sendAssignmentDM(
        helperId,
        ticket.program.channelId,
        ticket.messageId,
        ticketId,
        programId,
        ticket.program.name,
      );
    } catch (e) {
      console.error("Failed to send assignment DM: ", e);
    }
  }
}

export async function unassignTicketUser(
  actor: Actor,
  ticketId: string,
  programId: string,
  userId: string,
) {
  await requireHelper(actor, programId);
  const ticket = await getTicketInProgram(ticketId, programId);
  if (!ticket.program.managed)
    throw new ServiceError("This program is not a managed program");
  if (!ticket.assignees.some((a) => a.id === userId))
    throw new ServiceError("User is not assigned to this ticket");

  const remaining = ticket.assignees.filter((a) => a.id !== userId);

  await prisma.ticket.update({
    where: { id: ticketId },
    data: {
      assignees: { disconnect: { id: userId } },
      status: remaining.length === 0 ? 0 : ticket.status,
    },
  });
}

async function requireTagInProgram(tagId: string, programId: string) {
  const tag = await prisma.tag.findUnique({ where: { id: tagId } });
  if (!tag || tag.programId !== programId)
    throw new ServiceError("Tag does not belong to this program");
  return tag;
}

export async function createTag(actor: Actor, name: string, programId: string) {
  await requireOrg(actor, programId);
  if (name.trim().length === 0) throw new ServiceError("Tag name is empty");
  return await prisma.tag.create({
    data: { programId, name: name.trim() },
  });
}

export async function deleteTag(actor: Actor, id: string, programId: string) {
  await requireOrg(actor, programId);
  await requireTagInProgram(id, programId);
  await prisma.tag.delete({ where: { id } });
}

export async function connectTag(
  actor: Actor,
  tagId: string,
  ticketId: string,
  programId: string,
) {
  await requireHelper(actor, programId);
  await getTicketInProgram(ticketId, programId);
  await requireTagInProgram(tagId, programId);
  await prisma.ticket.update({
    where: { id: ticketId },
    data: { tag: { connect: { id: tagId } } },
  });
}

export async function disconnectTag(
  actor: Actor,
  tagId: string,
  ticketId: string,
  programId: string,
) {
  await requireHelper(actor, programId);
  await getTicketInProgram(ticketId, programId);
  await prisma.ticket.update({
    where: { id: ticketId },
    data: { tag: { disconnect: { id: tagId } } },
  });
}

export async function indexThread(
  actor: Actor,
  ticketId: string,
  programId: string,
) {
  await requireHelper(actor, programId);
  await getTicketInProgram(ticketId, programId);

  let resp: Response;
  try {
    resp = await fetch(buildScraperUrl(["api", "index-thread", ticketId]), {
      method: "POST",
      body: JSON.stringify({ ticketId }),
      headers: scraperHeaders(),
    });
  } catch {
    throw new ServiceError("SCRAPER_OFFLINE");
  }
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    if (body && typeof body.error === "string")
      throw new ServiceError(body.error);
    throw new ServiceError("Could not index thread");
  }
}

export async function reindexTicket(
  actor: Actor,
  ticketId: string,
  programId: string,
) {
  // admin-only feature
  requireAdmin(actor);
  await getTicketInProgram(ticketId, programId);

  let resp: Response;
  try {
    resp = await fetch(buildScraperUrl(["api", "reindex-ticket", ticketId]), {
      method: "POST",
      body: JSON.stringify({ ticketId, actorId: actor.userId }),
      headers: scraperHeaders(),
    });
  } catch {
    throw new ServiceError("SCRAPER_OFFLINE");
  }
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    if (body && typeof body.error === "string")
      throw new ServiceError(body.error);
    throw new ServiceError("Could not reindex ticket");
  }
}

// Returns the deleted ticket's program ID so callers can redirect.
export async function deleteTicket(actor: Actor, ticketId: string) {
  requireAdmin(actor);
  await prisma.iNote.deleteMany({ where: { ticketId } });
  await prisma.reply.deleteMany({ where: { ticketId } });
  const ticket = await prisma.ticket.delete({ where: { id: ticketId } });
  return ticket.programId;
}

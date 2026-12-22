"use server";
import { prisma } from "./prisma";
import { getSession, requireWebActor } from "./session";
import { AnswerActivity } from "./types";
import { buildScraperUrl } from "./scraper";
import * as stats from "./services/stats";
import * as ticketService from "./services/tickets";

export async function getUserAuthStatus() {
  const session = await getSession();
  if (!session || !session.user || !session.user.id)
    return { status: "unauthenticated" };
  return { status: "authenticated" };
}
export async function throwIfNoAuth() {
  const authStatus = await getUserAuthStatus();
  if (authStatus.status !== "authenticated") {
    throw new Error("unauthenticated");
  }
}
// "all" is the cross-program view, so it applies no program filter
function scopeProgramId(programId: string) {
  return programId === "all" ? undefined : programId;
}

export async function getSlackUser(id: string) {
  await throwIfNoAuth();
  return await prisma.slackUser.findUnique({
    where: {
      id: id,
    },
    include: {
      programs: true,
    },
  });
}
export async function getSlackUserDetailed(id: string, programId?: string) {
  await throwIfNoAuth();
  return await prisma.slackUser.findUnique({
    where: {
      id: id,
    },
    include: {
      programs: true,
      createdTickets: {
        where: {
          programId: programId,
        },
        include: {
          program: true,
          assignees: true,
          resolver: true,
          firstResponseUser: true,
        },
        orderBy: {
          dateCreated: "desc",
        },
      },
      resolvedTickets: {
        where: {
          programId: programId,
          assignees: {
            some: {
              id: id,
            },
          },
        },
        include: {
          program: true,
          assignees: true,
          resolver: true,
          firstResponseUser: true,
        },
        orderBy: {
          dateCreated: "desc",
        },
      },
      assignedTickets: {
        where: {
          programId: programId,
        },
        include: {
          program: true,
          assignees: true,
          resolver: true,
          firstResponseUser: true,
        },
        orderBy: {
          dateCreated: "desc",
        },
      },
      _count: {
        select: {
          programs: true,
          createdTickets: {
            where: {
              programId: programId,
            },
          },
          resolvedTickets: {
            where: {
              programId: programId,
              assignees: {
                some: {
                  id: id,
                },
              },
            },
          },
          assignedTickets: {
            where: {
              programId: programId,
            },
          },
          users: true,
        },
      },
    },
  });
}
// The stats below live in services/stats.ts so the MCP server can share them;
// these wrappers add the web session check.
export async function getAllAssignedAndResolvedTicketsCount(
  userId: string,
  programId?: string,
) {
  await throwIfNoAuth();
  return await stats.getAllAssignedAndResolvedTicketsCount(userId, programId);
}
export async function getUserRepliesCount(userId: string, programId?: string) {
  await throwIfNoAuth();
  return await stats.getUserRepliesCount(userId, programId);
}
export async function getUserFirstResponseTime(
  userId: string,
  oldest: Date,
  newest: Date,
  programId?: string,
) {
  await throwIfNoAuth();
  return await stats.getUserFirstResponseTime(userId, oldest, newest, programId);
}
export async function getUserResolveTime(
  userId: string,
  oldest: Date,
  newest: Date,
  programId?: string,
) {
  await throwIfNoAuth();
  return await stats.getUserResolveTime(userId, oldest, newest, programId);
}
export async function getUserAnswerActivity(
  userId: string,
  programId?: string,
): Promise<AnswerActivity> {
  await throwIfNoAuth();
  return await stats.getUserAnswerActivity(userId, programId);
}
export async function getProgramReplyActivity(
  programId: string,
  oldest: Date,
  newest: Date,
): Promise<AnswerActivity> {
  await throwIfNoAuth();
  return await stats.getProgramReplyActivity(programId, oldest, newest);
}
export async function getProgramTicketDistribution(oldest: Date, newest: Date) {
  await throwIfNoAuth();
  return await stats.getProgramTicketDistribution(oldest, newest);
}
export async function getUser(id: string) {
  await throwIfNoAuth();
  return await prisma.user.findUnique({
    where: {
      id: id,
    },
    include: {
      slackUser: {
        include: {
          programs: {
            include: {
              _count: {
                select: {
                  tickets: true,
                  assignedUsers: true,
                },
              },
            },
          },
        },
      },
      programsOrganizing: true,
    },
  });
}
export async function getPrograms() {
  return await prisma.program.findMany({
    include: {
      _count: {
        select: {
          tickets: true,
          assignedUsers: true,
        },
      },
    },
  });
}
export async function getAllProgramChannelIds(): Promise<string[]> {
  await throwIfNoAuth();
  const programs = await prisma.program.findMany({
    select: {
      channelId: true,
      helperChannelId: true,
    },
  });
  const ids = new Set<string>();
  for (const program of programs) {
    ids.add(program.channelId);
    if (program.helperChannelId) {
      ids.add(program.helperChannelId);
    }
  }
  return Array.from(ids);
}

export async function getProgram(id: string) {
  await throwIfNoAuth();
  return await prisma.program.findUnique({
    where: {
      id: id,
    },
    include: {
      assignedUsers: {
        include: {
          users: {
            include: {
              programsOrganizing: true,
            },
          },
        },
      },
      usersOrganizing: true,
      tags: true,
      poc: true,
    },
  });
}
export async function getProgramStatistics(
  id: string,
  oldest: Date,
  newest: Date,
) {
  await throwIfNoAuth();
  const session = await getSession();
  const programId = scopeProgramId(id);

  const ticketsResolved = await prisma.ticket.count({
    where: {
      programId,
      status: 2,
      dateCreated: {
        gte: oldest,
        lte: newest,
      },
    },
  });
  const ticketsAssigned = await prisma.ticket.count({
    where: {
      programId,
      status: 1,
      dateCreated: {
        gte: oldest,
        lte: newest,
      },
    },
  });
  const ticketsOpen = await prisma.ticket.count({
    where: {
      programId,
      status: 0,
      dateCreated: {
        gte: oldest,
        lte: newest,
      },
    },
  });
  let ticketsAssignedToMe = 0;
  if (session?.user.slackId) {
    ticketsAssignedToMe = await prisma.ticket.count({
      where: {
        programId,
        status: 1,
        assignees: {
          some: {
            id: session.user.slackUserId as string,
          },
        },
        dateCreated: {
          gte: oldest,
          lte: newest,
        },
      },
    });
  }
  const totalTickets = await prisma.ticket.count({
    where: {
      programId,
      dateCreated: {
        gte: oldest,
        lte: newest,
      },
    },
  });
  const usersTicketCount = await prisma.slackUser.findMany({
    where: {
      programs: {
        some: {
          id: programId,
        },
      },
    },
    include: {
      _count: {
        select: {
          assignedTickets: {
            where: {
              programId,
              dateCreated: {
                gte: oldest,
                lte: newest,
              },
            },
          },
        },
      },
    },
  });
  return {
    total: totalTickets,
    open: ticketsOpen,
    assigned: ticketsAssigned,
    assignedToMe: ticketsAssignedToMe,
    resolved: ticketsResolved,
    usersTicketCount: usersTicketCount,
  };
}
export async function getBacklogStatus(programId: string) {
  const session = await getSession();
  if (!session || !session.user || !session.user.id)
    throw new Error("unauthenticated");
  const resp = await fetch(buildScraperUrl(["api", "backlog", programId, "status"]), {
    headers: {
      "x-api-key": process.env["SCRAPER_API_KEY"]!,
    },
  });
  const respJson = await resp.json();
  if (!resp.ok) {
    throw new Error("Error fetching backlog status from backlogger");
  }
  return await respJson;
}

export async function getResolvedTicketsCount(
  programId: string,
  oldest: Date,
  newest: Date,
) {
  await throwIfNoAuth();
  return await stats.getResolvedTicketsCount(programId, oldest, newest);
}
export async function getHangTime(
  programId: string,
  oldest: Date,
  newest: Date,
) {
  await throwIfNoAuth();
  return await stats.getHangTime(programId, oldest, newest);
}
export async function getResolveTime(
  programId: string,
  oldest: Date,
  newest: Date,
) {
  const session = await getSession();
  if (!session || !session.user || !session.user.id) {
    return false;
  }
  return await stats.getResolveTime(programId, oldest, newest);
}
export async function isOrg(programId: string) {
  const session = await getSession();
  if (!session || !session.user || !session.user.id) {
    return false;
  }
  const user = await prisma.user.findUnique({
    where: {
      id: session.user.id,
    },
    include: {
      programsOrganizing: true,
    },
  });
  return (
    user?.isAdmin || user?.programsOrganizing.some((p) => p.id === programId)
  );
}

export async function getAllStats() {
  return await stats.getAllStats();
}
export async function getTicketsWithRepliesFromUser(userId: string) {
  await throwIfNoAuth();
  return await prisma.ticket.findMany({
    where: {
      replies: {
        some: {
          slackUserId: userId,
        },
      },
    },
    include: {
      program: true,
      assignees: true,
      resolver: true,
      firstResponseUser: true,
    },
    orderBy: {
      dateCreated: "desc",
    },
  });
}
export async function getTicket(ticketId: string) {
  await throwIfNoAuth();
  const ticket = await prisma.ticket.findUnique({
    where: {
      id: ticketId,
    },
    include: {
      replies: {
        include: {
          slackUser: {
            include: {
              programs: true,
            },
          },
        },
        orderBy: {
          dateCreated: "asc",
        },
      },
      slackUser: true,
      assignees: true,
      program: {
        include: {
          tags: true,
        },
      },
      tag: true,
    },
  });
  return ticket;
}
export async function isHelper(programId: string) {
  const session = await getSession();
  if (!session || !session.user || !session.user.slackId) {
    return false;
  }
  const c = await prisma.slackUser.count({
    where: {
      programs: {
        some: {
          id: programId,
        },
      },
      id: session.user.slackId,
    },
  });
  return c > 0;
}
export async function getINotes(ticketId: string, programId: string) {
  return await ticketService.getINotes(
    await requireWebActor(),
    ticketId,
    programId,
  );
}
export async function isAdmin() {
  const session = await getSession();
  if (!session || !session.user || !session.user.id) {
    return false;
  }
  const c = await prisma.user.count({
    where: {
      id: session.user.id,
      isAdmin: true
    },
  });
  return c > 0;
}

export async function canCreateManagedProgram() {
  const session = await getSession();
  if (!session || !session.user || !session.user.email) {
    return false;
  }
  if (session.user.email.toLowerCase().endsWith("@hackclub.com")) {
    return true;
  }
  return isAdmin();
}

export async function isSlackAuthenticated() {
  const session = await getSession();
  if (!session || !session.user || !session.user.id || !session.user.slackId) {
    return false;
  }
  const account = await prisma.account.findFirst({
    where: {
      userId: session.user.id,
      providerId: "slack",
    },
  });

  return !!account?.accessToken && account.accountId === session.user.slackId;
}
export async function getTicketByTs(ts: string) {
  return await prisma.ticket.findFirst({
    where: {
      messageId: ts
    }
  })
}

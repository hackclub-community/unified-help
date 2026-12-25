"use server";

import { headers } from "next/headers";
import { auth } from "./auth";
import { revalidatePath } from "next/cache";
import { prisma } from "./prisma";
import { createUser } from "./slack";
import { redirect } from "next/navigation";
import { canCreateManagedProgram, isAdmin, isOrg } from "./data";
import { throwIfNoAuth } from "./data";
import { buildScraperUrl } from "./scraper";
import { requireWebActor } from "./session";
import * as ticketService from "./services/tickets";
import * as aiClientService from "./services/ai-clients";

// most of the HC CDN implementation was created with AI

const ALLOWED_LOGO_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".ico",
];

function validateProgramLogo(url: string): string {
  if (!url) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid program icon URL");
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname.toLowerCase() !== "cdn.hackclub.com"
  ) {
    throw new Error("Program icons must be hosted on https://cdn.hackclub.com");
  }

  const pathname = parsed.pathname.toLowerCase();
  const hasImageExtension = ALLOWED_LOGO_EXTENSIONS.some((ext) =>
    pathname.endsWith(ext),
  );
  if (!hasImageExtension) {
    throw new Error(
      "Program icons must be image files (.png, .jpg, .jpeg, .gif, .webp, .svg, .ico)",
    );
  }

  return parsed.toString();
}

const MAX_LOGO_FILE_SIZE = 1024 * 1024; // 1 MB

async function uploadLogoToCdn(file: File): Promise<string> {
  const apiKey = process.env["HACKCLUB_CDN_API_KEY"];
  if (!apiKey || apiKey === "sk_cdn_...") {
    throw new Error("Hack Club CDN API key is not configured");
  }

  const uploadFormData = new FormData();
  uploadFormData.set("file", file);

  const resp = await fetch("https://cdn.hackclub.com/api/v4/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: uploadFormData,
  });

  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    if (body && typeof body.message === "string") {
      throw new Error(body.message);
    }
    throw new Error("Failed to upload program icon");
  }

  const data = await resp.json();
  if (!data.url || typeof data.url !== "string") {
    throw new Error("Invalid upload response");
  }

  return data.url;
}

export async function uploadProgramLogo(formData: FormData) {
  await throwIfNoAuth();

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    throw new Error("No file provided");
  }

  if (!file.type.startsWith("image/")) {
    throw new Error("Program icons must be image files");
  }

  if (file.size > MAX_LOGO_FILE_SIZE) {
    throw new Error("Program icons must be smaller than 1 MB");
  }

  return uploadLogoToCdn(file);
}

export async function lookupSlackUser(slackId: string) {
  await throwIfNoAuth();
  return await createUser(slackId);
}

export async function startBacklog(
  programId: string,
  backlogTo?: string | null,
  backlogFrom?: string | null,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  const resp = await fetch(buildScraperUrl(["api", "backlog", programId, "start"]), {
    method: "POST",
    body: JSON.stringify({
      programId: programId,
      backlogTo: backlogTo,
      backlogFrom: backlogFrom,
      actorId: session.user.slackUserId,
    }),
    headers: {
      "Content-type": "application/json",
      "x-api-key": process.env["SCRAPER_API_KEY"]!,
    },
  });
  if (!resp.ok) {
    throw new Error("Could not start backlog job");
  }
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}

export async function stopBacklog(programId: string) {
  await throwIfNoAuth();
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  const resp = await fetch(buildScraperUrl(["api", "backlog", programId, "stop"]), {
    method: "POST",
    body: JSON.stringify({
      programId: programId,
      actorId: session.user.id,
    }),
    headers: {
      "Content-type": "application/json",
      "x-api-key": process.env["SCRAPER_API_KEY"]!,
    },
  });
  if (!resp.ok) {
    throw new Error("Could not stop backlog job");
  }
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}

export async function addAsHelper(
  slackId: string,
  programId: string,
  revalidate: boolean = true,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  await createUser(slackId);
  await prisma.slackUser.update({
    where: {
      id: slackId,
    },
    data: {
      programs: {
        connect: {
          id: programId,
        },
      },
    },
  });
  if (revalidate) {
    revalidatePath(`/dashboard/programs/${programId}/settings`);
  }
}

export async function removeHelper(slackId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  const program = await prisma.program.findUnique({
    where: {
      id: programId,
    },
    include: {
      poc: true,
    },
  });
  if (slackId === program?.poc?.slackUserId)
    throw new Error("You cannot remove the PoC from this managed program");
  await prisma.slackUser.update({
    where: {
      id: slackId,
    },
    data: {
      programs: {
        disconnect: {
          id: programId,
        },
      },
    },
  });
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}

export async function saveUserGroup(groupId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      userGroup: groupId,
    },
  });
  indexUsersFromUserGroup(groupId, programId); // not async on purpose :p
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
export async function saveHelperChannelId(
  channelId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      helperChannelId: channelId,
    },
  });
  indexUsersFromChannel(channelId, programId); // not async on purpose :p
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
export async function updateInfo(
  programId: string,
  name: string,
  canAutoIndex: boolean,
  resolveKeyword: string,
  channelId: string,
  allowResolver: boolean,
  supportBotId: string,
  allowReply: boolean,
  logoFile: File | null,
  imageLink: string,
  createMessage: string,
  resolveMessage: string,
  supportBotName: string,
  claimed: boolean,
  nPlus: boolean,
  allowMcpReplies: boolean,
  mcpDisclosure: string,
  allowMcpResolve: boolean,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");

  let validatedLogo = "";
  if (logoFile) {
    validatedLogo = await uploadLogoToCdn(logoFile);
  } else if (imageLink) {
    validatedLogo = validateProgramLogo(imageLink);
  }

  const admin = await isAdmin();

  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      name: name,
      canAutoIndex: canAutoIndex,
      resolveKeyword: resolveKeyword,
      channelId: channelId,
      allowResolver: allowResolver,
      supportBotId: supportBotId,
      allowReply: allowReply,
      logo: validatedLogo,
      createMessage: createMessage,
      resolveMessage: resolveMessage,
      supportBotName: supportBotName,
      allowMcpReplies: allowMcpReplies,
      mcpDisclosure: mcpDisclosure.trim().slice(0, 500),
      allowMcpResolve: allowMcpResolve,
      ...(admin && { claimed, nPlus }),
    },
  });
  revalidatePath(`/dashboard/programs/${programId}/settings`);
  return validatedLogo;
}
export async function createProgram(
  name: string,
  channelId: string,
  canAutoIndex: boolean,
  logoFile: File | null,
  imageLink: string,
  resolveKeyword: string,
  claimed: boolean,
) {
  await throwIfNoAuth();
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  if (await isAdmin()) {
    throw new Error("unauthorized");
  }

  let validatedLogo = "";
  if (logoFile) {
    validatedLogo = await uploadLogoToCdn(logoFile);
  } else if (imageLink) {
    validatedLogo = validateProgramLogo(imageLink);
  }

  const admin = await isAdmin();

  const program = await prisma.program.create({
    data: {
      name: name,
      channelId: channelId,
      canAutoIndex: canAutoIndex,
      logo: validatedLogo,
      resolveKeyword: resolveKeyword,
      usersOrganizing: {
        connect: {
          id: session.user.id,
        },
      },
      assignedUsers: {
        connect: {
          id: session.user.slackId as string,
        },
      },
      ...(admin && { claimed }),
    },
  });
  redirect(`/dashboard/programs/${program.id}`);
}
export async function createManagedProgram(
  name: string,
  helpChannelId: string,
  orgChannelId: string,
  logoFile: File | null,
  imageLink: string,
  createMessage: string,
  resolveMessage: string,
  supportBotName: string,
) {
  await throwIfNoAuth();
  if (!(await canCreateManagedProgram())) throw new Error("unauthorized");
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }

  let validatedLogo = "";
  if (logoFile) {
    validatedLogo = await uploadLogoToCdn(logoFile);
  } else if (imageLink) {
    validatedLogo = validateProgramLogo(imageLink);
  }

  const program = await prisma.program.create({
    data: {
      name: name,
      managed: true,
      channelId: helpChannelId,
      canAutoIndex: true,
      logo: validatedLogo,
      resolveKeyword: "marked this as resolved",
      createMessage: createMessage,
      resolveMessage: resolveMessage,
      usersOrganizing: {
        connect: {
          id: session.user.id,
        },
      },
      assignedUsers: {
        connect: {
          id: session.user.slackId as string,
        },
      },
      supportBotName: supportBotName,
      supportBotId: process.env["SLACK_BOT_ID"],
      allowReply: true,
      allowResolver: true,
      claimed: true,
      pocUserId: session.user.id,
    },
  });
  await saveHelperChannelId(orgChannelId, program.id);
  redirect(`/dashboard/programs/${program.id}/settings`);
}
export async function indexUsersFromUserGroup(
  groupId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  const resp = await fetch(buildScraperUrl(["api", "index-user-group", programId]), {
    method: "POST",
    body: JSON.stringify({
      usergroupId: groupId,
    }),
    headers: {
      "Content-type": "application/json",
      "x-api-key": process.env["SCRAPER_API_KEY"]!,
    },
  });
  if (!resp.ok) {
    throw new Error("Could not start user indexing");
  }
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}

export async function indexUsersFromChannel(
  channelId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  const resp = await fetch(buildScraperUrl(["api", "index-channel", programId]), {
    method: "POST",
    body: JSON.stringify({
      channelId: channelId,
    }),
    headers: {
      "Content-type": "application/json",
      "x-api-key": process.env["SCRAPER_API_KEY"]!,
    },
  });
  if (!resp.ok) {
    throw new Error("Could not start user indexing");
  }
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}

export async function promoteHelper(userId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");
  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      usersOrganizing: {
        connect: {
          id: userId,
        },
      },
    },
  });
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
export async function demoteHelper(userId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw new Error("unauthorized");

  const program = await prisma.program.findUnique({
    where: {
      id: programId,
    },
    include: {
      poc: true,
    },
  });
  if (userId === program?.poc?.id)
    throw new Error("You cannot demote the PoC from this managed program");

  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      usersOrganizing: {
        disconnect: {
          id: userId,
        },
      },
    },
  });
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
export async function reassignPoc(userId: string, programId: string) {
  await throwIfNoAuth();
  const admin = await isAdmin();
  if (!admin) throw new Error("unauthorized");

  const program = await prisma.program.findUnique({
    where: {
      id: programId,
    },
  });
  if (!program) throw new Error("Program not found");
  if (!program.managed)
    throw new Error("This program is not a managed program");

  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
  });
  if (!user) throw new Error("Selected user is not registered on Unified Help");

  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      poc: {
        connect: {
          id: userId,
        },
      },
      usersOrganizing: {
        connect: {
          id: userId,
        },
      },
    },
  });
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
// Ticket actions delegate to app/lib/services/tickets.ts, which the MCP server
// shares, so permission checks live in one place.
export async function createTag(name: string, programId: string) {
  await ticketService.createTag(await requireWebActor(), name, programId);
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
export async function deleteTag(id: string, programId: string) {
  await ticketService.deleteTag(await requireWebActor(), id, programId);
  revalidatePath(`/dashboard/programs/${programId}/settings`);
}
export async function connectTag(
  tagId: string,
  ticketId: string,
  programId: string,
) {
  await ticketService.connectTag(
    await requireWebActor(),
    tagId,
    ticketId,
    programId,
  );
}
export async function disconnectTag(
  tagId: string,
  ticketId: string,
  programId: string,
) {
  await ticketService.disconnectTag(
    await requireWebActor(),
    tagId,
    ticketId,
    programId,
  );
}
export async function assignTicketToHelper(
  ticketId: string,
  programId: string,
  helperId: string,
) {
  await ticketService.assignTicketToHelper(
    await requireWebActor(),
    ticketId,
    programId,
    helperId,
  );
}
export async function unassignTicketUser(
  ticketId: string,
  programId: string,
  userId: string,
) {
  await ticketService.unassignTicketUser(
    await requireWebActor(),
    ticketId,
    programId,
    userId,
  );
}
export async function reindexTicket(ticketId: string, programId: string) {
  await ticketService.reindexTicket(
    await requireWebActor(),
    ticketId,
    programId,
  );
}
export async function indexThread(ticketId: string, programId: string) {
  await ticketService.indexThread(await requireWebActor(), ticketId, programId);
}
export async function replyToTicket(
  ticketId: string,
  programId: string,
  message: string,
) {
  await ticketService.replyToTicket(
    await requireWebActor(),
    ticketId,
    programId,
    message,
  );
}
export async function resolveTicket(ticketId: string) {
  await ticketService.resolveTicket(await requireWebActor(), ticketId);
}

export async function resolveTicketWithMacro(
  ticketId: string,
  macroId: number,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  messageId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  programId: string,
) {
  // The thread timestamp and program are read from the database rather than
  // trusted from the client.
  await ticketService.resolveTicketWithMacro(
    await requireWebActor(),
    ticketId,
    macroId,
  );
}

export async function reopenTicket(ticketId: string) {
  await ticketService.reopenTicket(await requireWebActor(), ticketId);
}

export async function postINote(
  ticketId: string,
  programId: string,
  message: string,
) {
  await ticketService.postINote(
    await requireWebActor(),
    ticketId,
    programId,
    message,
  );
}
export async function deleteProgram(programId: string) {
  await throwIfNoAuth();
  const admin = await isAdmin();
  if (!admin) throw new Error("Unauthorized");
  const tickets = await prisma.ticket.findMany({
    where: {
      programId: programId,
    },
  });
  for (let i = 0; i < tickets.length; i++) {
    await prisma.reply.deleteMany({
      where: {
        ticketId: tickets[i].id,
      },
    });
    await prisma.iNote.deleteMany({
      where: {
        ticketId: tickets[i].id,
      },
    });
  }
  await prisma.tag.deleteMany({
    where: {
      programId: programId,
    },
  });
  await prisma.ticket.deleteMany({
    where: {
      programId: programId,
    },
  });
  await prisma.program.delete({
    where: {
      id: programId,
    },
  });
  revalidatePath("/dashboard");
  redirect("/dashboard");
}
export async function deleteTicket(ticketId: string) {
  const programId = await ticketService.deleteTicket(
    await requireWebActor(),
    ticketId,
  );
  redirect(`/dashboard/programs/${programId}`);
}

// Connected AI (MCP) clients, managed from /dashboard/ai-clients. Each user
// can only revoke their own tokens.
export async function revokeAiClient(clientId: string) {
  const actor = await requireWebActor();
  if (typeof clientId !== "string" || !clientId) throw new Error("bad client");
  await aiClientService.revokeAiClient(actor.userId, clientId);
  revalidatePath("/dashboard/ai-clients");
}

export async function revokeAllAiClients() {
  const actor = await requireWebActor();
  await aiClientService.revokeAllAiClients(actor.userId);
  revalidatePath("/dashboard/ai-clients");
}

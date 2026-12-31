"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { auth } from "./auth";
import { revalidatePath } from "next/cache";
import { prisma } from "./prisma";
import {
  assertPublicChannel,
  createUser,
  isPublicChannel,
  isParentMessageDeleted,
  notifyAdmins,
  postMessageAsResolver,
  replyAsUser,
  sendAssignmentDM,
} from "./slack";
import { redirect } from "next/navigation";
import { canCreateManagedProgram, isAdmin, isHelper, isOrg } from "./data";
import { throwIfNoAuth } from "./data";
import { buildScraperUrl } from "./scraper";
import { diffFields, writeAuditLog, type AuditEntry } from "./audit";
import { denyAccess, watchDestructiveActivity } from "./security";
import { MAX_MESSAGE_LENGTH } from "./limits";

async function auditAction(entry: AuditEntry) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  await writeAuditLog(
    {
      userId: session?.user?.id ?? null,
      slackId: session?.user?.slackId ?? null,
    },
    entry,
  );
}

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
  if (!(await canCreateManagedProgram())) throw await denyAccess("uploadProgramLogo", "not_permitted");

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
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  const isOrganizer =
    (await isAdmin()) ||
    (await prisma.program.count({
      where: {
        usersOrganizing: {
          some: {
            id: session.user.id,
          },
        },
      },
    })) > 0;
  if (!isOrganizer) throw await denyAccess("lookupSlackUser", "not_permitted");
  return await createUser(slackId);
}

export async function startBacklog(
  programId: string,
  backlogTo?: string | null,
  backlogFrom?: string | null,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("startBacklog", "not_permitted");
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  const program = await prisma.program.findUnique({
    where: { id: programId },
    select: { name: true, channelId: true, managed: true },
  });
  if (!program) throw new Error("Program not found");
  if (program.managed && !(await isAdmin()))
    throw await denyAccess("startBacklog", "not_permitted");
  if (!(await isPublicChannel(program.channelId))) {
    return {
      error:
        "This program's channel is private, so it can't be backlogged. Change the channel ID to a public channel in Info first.",
    };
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
  after(() =>
    notifyAdmins(
      `A backlog job was started for ${program.name} by <@${session.user.slackId}> (${backlogFrom ?? "beginning"} to ${backlogTo ?? "now"}).`,
    ),
  );
  await auditAction({
    action: "program.backlog.start",
    targetType: "program",
    targetId: programId,
    programId,
    details: { backlogFrom: backlogFrom ?? null, backlogTo: backlogTo ?? null },
  });
  revalidatePath(`/programs/${programId}/settings`);
}

export async function stopBacklog(programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("stopBacklog", "not_permitted");
  const program = await prisma.program.findUnique({
    where: { id: programId },
    select: { managed: true },
  });
  if (program?.managed && !(await isAdmin()))
    throw await denyAccess("stopBacklog", "not_permitted");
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
  await auditAction({
    action: "program.backlog.stop",
    targetType: "program",
    targetId: programId,
    programId,
  });
  revalidatePath(`/programs/${programId}/settings`);
}

export async function addAsHelper(
  slackId: string,
  programId: string,
  revalidate: boolean = true,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("addAsHelper", "not_permitted");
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
  await auditAction({
    action: "program.helper.add",
    targetType: "slack_user",
    targetId: slackId,
    programId,
  });
  if (revalidate) {
    revalidatePath(`/programs/${programId}/settings`);
  }
}

export async function removeHelper(slackId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("removeHelper", "not_permitted");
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
  await auditAction({
    action: "program.helper.remove",
    targetType: "slack_user",
    targetId: slackId,
    programId,
  });
  revalidatePath(`/programs/${programId}/settings`);
}

export async function saveUserGroup(groupId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("saveUserGroup", "not_permitted");
  const current = await prisma.program.findUnique({
    where: { id: programId },
    select: { userGroup: true },
  });
  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      userGroup: groupId,
    },
  });
  await auditAction({
    action: "program.user_group.update",
    targetType: "program",
    targetId: programId,
    programId,
    details: { from: current?.userGroup ?? null, to: groupId },
  });
  indexUsersFromUserGroup(groupId, programId); // not async on purpose :p
  revalidatePath(`/programs/${programId}/settings`);
}
async function writeHelperChannelId(channelId: string, programId: string) {
  await prisma.program.update({
    where: {
      id: programId,
    },
    data: {
      helperChannelId: channelId,
    },
  });
  indexUsersFromChannel(channelId, programId); // not async on purpose :p
}
export async function saveHelperChannelId(
  channelId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("saveHelperChannelId", "not_permitted");
  if (!(await isAdmin())) throw await denyAccess("saveHelperChannelId", "not_admin");
  const current = await prisma.program.findUnique({
    where: { id: programId },
    select: { name: true, helperChannelId: true },
  });
  await writeHelperChannelId(channelId, programId);
  if (current?.helperChannelId && current.helperChannelId !== channelId) {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    after(() =>
      notifyAdmins(
        `The organizer channel ID for ${current.name} was changed from ${current.helperChannelId} to ${channelId} by <@${session?.user?.slackId}>.`,
      ),
    );
  }
  await auditAction({
    action: "program.helper_channel.update",
    targetType: "program",
    targetId: programId,
    programId,
    details: {
      from: current?.helperChannelId ?? null,
      to: channelId,
    },
  });
  revalidatePath(`/programs/${programId}/settings`);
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
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("updateInfo", "not_permitted");

  const admin = await isAdmin();

  const current = await prisma.program.findUnique({
    where: { id: programId },
    select: {
      name: true,
      channelId: true,
      canAutoIndex: true,
      resolveKeyword: true,
      allowResolver: true,
      supportBotId: true,
      allowReply: true,
      logo: true,
      createMessage: true,
      resolveMessage: true,
      supportBotName: true,
      claimed: true,
      nPlus: true,
    },
  });
  if (!admin && current?.channelId !== channelId)
    throw await denyAccess("updateInfo", "not_admin");
  if (
    current?.channelId !== channelId &&
    !(await isPublicChannel(channelId))
  ) {
    return {
      channelIdError:
        "This needs to be a public Slack channel. Private channels can't be used for help tickets.",
    };
  }

  let validatedLogo = "";
  if (logoFile) {
    validatedLogo = await uploadLogoToCdn(logoFile);
  } else if (imageLink) {
    validatedLogo = validateProgramLogo(imageLink);
  }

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
      ...(admin && { claimed, nPlus }),
    },
  });
  if (current) {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    const changes = diffFields(current, {
      name,
      canAutoIndex,
      resolveKeyword,
      channelId,
      allowResolver,
      supportBotId,
      allowReply,
      logo: validatedLogo,
      createMessage,
      resolveMessage,
      supportBotName,
      ...(admin && { claimed, nPlus }),
    });
    if (Object.keys(changes).length > 0) {
      await writeAuditLog(
        {
          userId: session?.user?.id ?? null,
          slackId: session?.user?.slackId ?? null,
        },
        {
          action: "program.update",
          targetType: "program",
          targetId: programId,
          programId,
          details: changes,
        },
      );
    }
    const adminFieldsChanged = ["claimed", "nPlus"].filter((k) => k in changes);
    if (adminFieldsChanged.length > 0) {
      after(() =>
        notifyAdmins(
          `${name} had ${adminFieldsChanged.join(" and ")} changed on Unified Help by <@${session?.user?.slackId}>.`,
        ),
      );
    }
  }
  if (current && current.channelId !== channelId) {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    after(() =>
      notifyAdmins(
        `The channel ID for ${name} was changed from ${current.channelId} to ${channelId} by <@${session?.user?.slackId}>.`,
      ),
    );
  }
  revalidatePath(`/programs/${programId}/settings`);
  return { logo: validatedLogo };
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

  const admin = await isAdmin();

  if (!admin) {
    throw await denyAccess("createProgram", "not_admin");
  }
  await assertPublicChannel(channelId);

  let validatedLogo = "";
  if (logoFile) {
    validatedLogo = await uploadLogoToCdn(logoFile);
  } else if (imageLink) {
    validatedLogo = validateProgramLogo(imageLink);
  }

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
  after(() =>
    notifyAdmins(
      `A new program, ${name}, was created by <@${session.user.slackId}>.`,
    ),
  );
  await writeAuditLog(
    { userId: session.user.id, slackId: session.user.slackId ?? null },
    {
      action: "program.create",
      targetType: "program",
      targetId: program.id,
      programId: program.id,
      details: {
        name,
        channelId,
        canAutoIndex,
        resolveKeyword,
        logo: validatedLogo,
        claimed,
      },
    },
  );
  redirect(`/programs/${program.id}`);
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
  if (!(await canCreateManagedProgram())) throw await denyAccess("createManagedProgram", "not_permitted");
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }
  if (!(await isPublicChannel(helpChannelId))) {
    return {
      helpChannelIdError:
        "This needs to be a public Slack channel. Private channels can't be used for help tickets.",
    };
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
  after(() =>
    notifyAdmins(
      `A new managed program, ${name}, was created by <@${session.user.slackId}>.`,
    ),
  );
  await writeHelperChannelId(orgChannelId, program.id);
  await writeAuditLog(
    { userId: session.user.id, slackId: session.user.slackId ?? null },
    {
      action: "program.managed.create",
      targetType: "program",
      targetId: program.id,
      programId: program.id,
      details: {
        name,
        channelId: helpChannelId,
        helperChannelId: orgChannelId,
        logo: validatedLogo,
        supportBotName,
      },
    },
  );
  redirect(`/programs/${program.id}/settings`);
}
export async function indexUsersFromUserGroup(
  groupId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("indexUsersFromUserGroup", "not_permitted");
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
  await writeAuditLog(
    { userId: session.user.id, slackId: session.user.slackId ?? null },
    {
      action: "program.users.index",
      targetType: "user_group",
      targetId: groupId,
      programId,
    },
  );
  revalidatePath(`/programs/${programId}/settings`);
}

export async function indexUsersFromChannel(
  channelId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("indexUsersFromChannel", "not_permitted");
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
  await writeAuditLog(
    { userId: session.user.id, slackId: session.user.slackId ?? null },
    {
      action: "program.users.index",
      targetType: "channel",
      targetId: channelId,
      programId,
    },
  );
  revalidatePath(`/programs/${programId}/settings`);
}

export async function promoteHelper(userId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("promoteHelper", "not_permitted");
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
  await auditAction({
    action: "program.organizer.add",
    targetType: "user",
    targetId: userId,
    programId,
  });
  revalidatePath(`/programs/${programId}/settings`);
}
export async function demoteHelper(userId: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("demoteHelper", "not_permitted");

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
  await auditAction({
    action: "program.organizer.remove",
    targetType: "user",
    targetId: userId,
    programId,
  });
  revalidatePath(`/programs/${programId}/settings`);
}
export async function reassignPoc(userId: string, programId: string) {
  await throwIfNoAuth();
  const admin = await isAdmin();
  if (!admin) throw await denyAccess("reassignPoc", "not_admin");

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
  await auditAction({
    action: "program.poc.reassign",
    targetType: "user",
    targetId: userId,
    programId,
    details: { from: program.pocUserId, to: userId },
  });
  revalidatePath(`/programs/${programId}/settings`);
}
export async function createTag(name: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("createTag", "not_permitted");

  const tag = await prisma.tag.create({
    data: {
      programId: programId,
      name: name,
    },
  });
  await auditAction({
    action: "program.tag.create",
    targetType: "tag",
    targetId: tag.id,
    programId,
    details: { name },
  });
  revalidatePath(`/programs/${programId}/settings`);
}
export async function deleteTag(id: string, programId: string) {
  await throwIfNoAuth();
  const org = await isOrg(programId);
  if (!org) throw await denyAccess("deleteTag", "not_permitted");

  const tag = await prisma.tag.findUnique({
    where: { id: id },
    select: { programId: true, name: true },
  });
  if (!tag || tag.programId !== programId) throw await denyAccess("deleteTag", "resource_mismatch");

  await prisma.tag.delete({
    where: {
      id: id,
    },
  });
  await auditAction({
    action: "program.tag.delete",
    targetType: "tag",
    targetId: id,
    programId,
    details: { name: tag.name },
  });
  revalidatePath(`/programs/${programId}/settings`);
}
export async function connectTag(
  tagId: string,
  ticketId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("connectTag", "not_permitted");
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("connectTag", "resource_mismatch");
  const tag = await prisma.tag.findUnique({
    where: { id: tagId },
    select: { programId: true },
  });
  if (!tag || tag.programId !== programId) throw await denyAccess("connectTag", "resource_mismatch");
  const t = await prisma.ticket.update({
    where: {
      id: ticketId,
    },
    data: {
      tag: {
        connect: {
          id: tagId,
        },
      },
    },
  });
  revalidatePath(`/programs/${t.programId}/ticket/${t.id}`);
}
export async function disconnectTag(
  tagId: string,
  ticketId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("disconnectTag", "not_permitted");
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("disconnectTag", "resource_mismatch");
  const tag = await prisma.tag.findUnique({
    where: { id: tagId },
    select: { programId: true },
  });
  if (!tag || tag.programId !== programId) throw await denyAccess("disconnectTag", "resource_mismatch");
  const t = await prisma.ticket.update({
    where: {
      id: ticketId,
    },
    data: {
      tag: {
        disconnect: {
          id: tagId,
        },
      },
    },
  });
  revalidatePath(`/programs/${t.programId}/ticket/${t.id}`);
}
export async function assignTicketToHelper(
  ticketId: string,
  programId: string,
  helperId: string,
) {
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("assignTicketToHelper", "not_permitted");

  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { program: true, assignees: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("assignTicketToHelper", "resource_mismatch");
  if (!ticket.program.managed)
    throw new Error("This program is not a managed program");

  const isAssignedUser = await prisma.slackUser.count({
    where: {
      id: helperId,
      programs: {
        some: {
          id: programId,
        },
      },
    },
  });
  if (isAssignedUser === 0) throw new Error("Selected user is not a helper");
  if (ticket.assignees.some((a) => a.id === helperId)) {
    return;
  }

  await prisma.ticket.update({
    where: {
      id: ticketId,
    },
    data: {
      assignees: {
        connect: {
          id: helperId,
        },
      },
      status: ticket.status === 0 ? 1 : ticket.status,
    },
  });

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (session?.user?.slackId !== helperId) {
    try {
      await sendAssignmentDM(
        helperId,
        ticket.program.channelId,
        ticket.messageId,
        ticketId,
        programId,
        ticket.program.name
      );
    } catch (e) {
      console.error("Failed to send assignment DM: ", e);
    }
  }

  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}
export async function unassignTicketUser(
  ticketId: string,
  programId: string,
  userId: string,
) {
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("unassignTicketUser", "not_permitted");

  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { assignees: true, program: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("unassignTicketUser", "resource_mismatch");
  if (!ticket.program.managed)
    throw new Error("This program is not a managed program");
  if (!ticket.assignees.some((a) => a.id === userId))
    throw new Error("User is not assigned to this ticket");

  const remaining = ticket.assignees.filter((a) => a.id !== userId);

  await prisma.ticket.update({
    where: {
      id: ticketId,
    },
    data: {
      assignees: {
        disconnect: {
          id: userId,
        },
      },
      status: remaining.length === 0 ? 0 : ticket.status,
    },
  });

  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}
export async function reindexTicket(ticketId: string, programId: string) {
  // this was ai generated as this is an admin-only feature
  await throwIfNoAuth();
  const admin = await isAdmin();
  if (!admin) throw await denyAccess("reindexTicket", "not_admin");
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("reindexTicket", "resource_mismatch");

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.id) {
    throw new Error("unauthenticated");
  }

  let resp: Response;
  try {
    resp = await fetch(buildScraperUrl(["api", "reindex-ticket", ticketId]), {
      method: "POST",
      body: JSON.stringify({
        ticketId: ticketId,
        actorId: session.user.id,
      }),
      headers: {
        "Content-type": "application/json",
        "x-api-key": process.env["SCRAPER_API_KEY"]!,
      },
    });
  } catch {
    throw new Error("SCRAPER_OFFLINE");
  }
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    if (body && typeof body.error === "string") throw new Error(body.error);
    throw new Error("Could not reindex ticket");
  }
  await auditAction({
    action: "ticket.reindex",
    targetType: "ticket",
    targetId: ticketId,
    programId,
  });
  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}
export async function indexThread(ticketId: string, programId: string) {
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("indexThread", "not_permitted");
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("indexThread", "resource_mismatch");

  let resp: Response;
  try {
    resp = await fetch(buildScraperUrl(["api", "index-thread", ticketId]), {
      method: "POST",
      body: JSON.stringify({
        ticketId: ticketId,
      }),
      headers: {
        "Content-type": "application/json",
        "x-api-key": process.env["SCRAPER_API_KEY"]!,
      },
    });
  } catch {
    throw new Error("SCRAPER_OFFLINE");
  }
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    if (body && typeof body.error === "string") throw new Error(body.error);
    throw new Error("Could not index thread");
  }
  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}
export async function replyToTicket(
  ticketId: string,
  programId: string,
  message: string,
  enableCtx: boolean,
) {
  if (message.length === 0) throw new Error("Message is too short");
  if (message.length > MAX_MESSAGE_LENGTH)
    throw new Error(`Message is too long (max ${MAX_MESSAGE_LENGTH} characters)`);

  let assignedFirst = false;

  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("replyToTicket", "not_permitted");

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.slackId) {
    throw new Error("unauthenticated");
  }

  let ticket = await prisma.ticket.findUnique({
    where: {
      id: ticketId,
    },
    include: {
      _count: {
        select: {
          assignees: true,
        },
      },
      program: true,
    },
  });

  if (!ticket) throw new Error("No ticket");
  if (ticket.programId !== programId) throw await denyAccess("replyToTicket", "resource_mismatch");
  if (!ticket.program.allowReply)
    throw new Error("Program has disabled replying");

  if (
    await isParentMessageDeleted(ticket.messageId, ticket.program.channelId)
  ) {
    throw new Error("PARENT_MESSAGE_DELETED");
  }

  const slackAccount = await prisma.account.findFirst({
    where: { userId: session.user.id, providerId: "slack" },
    select: { id: true },
  });
  if (!slackAccount) throw new Error("SLACK_NOT_LINKED");
  const tokenRes = await auth.api.getAccessToken({
    body: { accountId: slackAccount.id },
    headers: await headers(),
  });
  if (!tokenRes?.accessToken) {
    throw new Error("SLACK_NOT_LINKED");
  }

  let r = await prisma.reply.create({
    data: {
      ticketId: ticketId,
      slackUserId: session.user.slackId,
      message: message,
      dateCreated: new Date(),
    },
    include: {
      slackUser: {
        include: {
          programs: true,
        },
      },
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
        where: {
          id: ticket.id,
        },
        data: {
          firstResponseUserId: r.slackUserId,
          assignDate: r.dateCreated,
        },
        include: {
          _count: {
            select: {
              assignees: true,
            },
          },
          program: true,
        },
      });
    }
    try {
      ticket = await prisma.ticket.update({
        where: {
          id: ticketId,
        },
        data: {
          assignees: {
            connect: [{ id: r.slackUserId }],
          },
          status: 1,
        },
        include: {
          _count: {
            select: {
              assignees: true,
            },
          },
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
    r.slackUser.id,
    message,
    enableCtx,
    programId,
    ticketId,
  );

  r = await prisma.reply.update({
    where: {
      id: r.id,
    },
    data: {
      messageId: slackR.message?.ts,
    },
    include: {
      slackUser: {
        include: {
          programs: true,
        },
      },
    },
  });
  if (assignedFirst) {
    ticket = await prisma.ticket.update({
      where: {
        id: ticket.id,
      },
      data: {
        responseTime: Number(r.messageId) - Number(ticket.messageId),
      },
      include: {
        _count: {
          select: {
            assignees: true,
          },
        },
        program: true,
      },
    });
  }
  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}
export async function resolveTicket(ticketId: string) {
  await throwIfNoAuth();

  const ticket = await prisma.ticket.findUnique({
    where: {
      id: ticketId,
    },
    include: {
      program: true,
    },
  });

  if (!ticket) return;
  if (!ticket.program.allowResolver)
    throw new Error("Program does not allow resolving through Unified Help");

  const helper = await isHelper(ticket.programId);
  if (!helper) throw await denyAccess("resolveTicket", "not_permitted");

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.slackId) {
    throw new Error("unauthenticated");
  }

  if (
    await isParentMessageDeleted(ticket.messageId, ticket.program.channelId)
  ) {
    throw new Error("PARENT_MESSAGE_DELETED");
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
          actorId: session.user.slackUserId,
        }),
        headers: {
          "Content-type": "application/json",
          "x-api-key": process.env["SCRAPER_API_KEY"]!,
        },
      },
    );
  }
  try {
    await prisma.ticket.update({
      where: {
        id: ticket.id,
      },
      data: {
        resolverId: session.user.slackId,
        status: 2,
      },
      include: {
        program: true,
      },
    });
  } catch (e) {
    console.error("Problem assigning a resolver: ", e);
    console.error("Resolver: ", session.user.slackId);
    console.error("Occurred on ticket ", ticket.id);
    throw e;
  }

  await postMessageAsResolver(
    "?resolve",
    ticket.program.nPlus,
    ticket.id,
    ticket.programId,
  );

  revalidatePath(`/programs/${ticket.programId}/ticket/${ticketId}`);
}

export async function resolveTicketWithMacro(
  ticketId: string,
  macroId: number,
  messageId: string,
  programId: string,
) {
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("resolveTicketWithMacro", "not_permitted");
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("resolveTicketWithMacro", "resource_mismatch");

  await fetch(buildScraperUrl(["api", "ticket", ticketId, "resolve-with-macro"]), {
    method: "POST",
    body: JSON.stringify({
      ticketId: ticketId,
      resolveTime: (Date.now() - Number(messageId) * 1000) / 1000,
      resolveDate: new Date(),
      macroId: macroId,
      threadTs: messageId,
    }),
    headers: {
      "Content-type": "application/json",
      "x-api-key": process.env["SCRAPER_API_KEY"]!,
    },
  });
  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}

export async function reopenTicket(ticketId: string) {
  await throwIfNoAuth();

  const ticket = await prisma.ticket.findUnique({
    where: {
      id: ticketId,
    },
    include: {
      program: true,
      assignees: true,
    },
  });

  if (!ticket) return;
  if (!ticket.program.allowResolver)
    throw new Error("Program does not allow resolving through Unified Help");

  const helper = await isHelper(ticket.programId);
  if (!helper) throw await denyAccess("reopenTicket", "not_permitted");

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.slackId) {
    throw new Error("unauthenticated");
  }

  if (
    await isParentMessageDeleted(ticket.messageId, ticket.program.channelId)
  ) {
    throw new Error("PARENT_MESSAGE_DELETED");
  }

  if (ticket.program.managed) {
    await fetch(buildScraperUrl(["api", "ticket", ticketId, "reopen-managed"]), {
      method: "POST",
      body: JSON.stringify({
        ticketId: ticketId,
        actor: session.user.slackUserId,
        threadTs: ticket.messageId,
      }),
      headers: {
        "Content-type": "application/json",
        "x-api-key": process.env["SCRAPER_API_KEY"]!,
      },
    });
    return;
  }
  try {
    await prisma.ticket.update({
      where: {
        id: ticket.id,
      },
      data: {
        resolver: {
          disconnect: true,
        },
        resolveTime: 0,
        status: ticket.assignees.length > 0 ? 1 : 0,
        resolveDate: null,
      },
      include: {
        assignees: true,
      },
    });
  } catch (e) {
    console.error("Problem reopening: ", e);
    console.error("Occurred on ticket ", ticket.id);
    throw e;
  }

  await postMessageAsResolver(
    "?reopen",
    ticket.program.nPlus,
    ticket.id,
    ticket.programId,
  );

  revalidatePath(`/programs/${ticket.programId}/ticket/${ticketId}`);
}

export async function postINote(
  ticketId: string,
  programId: string,
  message: string,
) {
  if (message.length > MAX_MESSAGE_LENGTH)
    throw new Error(`Note is too long (max ${MAX_MESSAGE_LENGTH} characters)`);
  await throwIfNoAuth();
  const helper = await isHelper(programId);
  if (!helper) throw await denyAccess("postINote", "not_permitted");
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { programId: true },
  });
  if (!ticket || ticket.programId !== programId)
    throw await denyAccess("postINote", "resource_mismatch");

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session || !session.user || !session.user.slackId) {
    throw new Error("unauthenticated");
  }
  await prisma.iNote.create({
    data: {
      ticketId: ticketId,
      slackUserId: session.user.slackId,
      message: message,
    },
  });
  revalidatePath(`/programs/${programId}/ticket/${ticketId}`);
}
export async function deleteProgram(programId: string) {
  await throwIfNoAuth();
  const admin = await isAdmin();
  if (!admin) throw await denyAccess("deleteProgram", "not_admin", "Unauthorized");
  const deletedProgram = await prisma.program.findUnique({
    where: { id: programId },
    select: { name: true },
  });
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
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  after(() =>
    notifyAdmins(
      `${deletedProgram?.name ?? programId} was deleted on Unified Help by <@${session?.user?.slackId}>, along with all of its tickets.`,
    ),
  );
  await auditAction({
    action: "program.delete",
    targetType: "program",
    targetId: programId,
    programId,
    details: { name: deletedProgram?.name ?? null },
  });
  await watchDestructiveActivity();
  revalidatePath("/dashboard");
  redirect("/dashboard");
}
export async function deleteTicket(ticketId: string) {
  await throwIfNoAuth();
  const admin = await isAdmin();
  if (!admin) throw await denyAccess("deleteTicket", "not_admin", "Unauthorized");

  await prisma.iNote.deleteMany({
    where: {
      ticketId: ticketId,
    },
  });

  await prisma.reply.deleteMany({
    where: {
      ticketId: ticketId,
    },
  });

  const ticket = await prisma.ticket.delete({
    where: {
      id: ticketId,
    },
  });
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  after(() =>
    notifyAdmins(
      `Ticket ${ticketId} in program ${ticket.programId} was deleted on Unified Help by <@${session?.user?.slackId}>.`,
    ),
  );
  await auditAction({
    action: "ticket.delete",
    targetType: "ticket",
    targetId: ticketId,
    programId: ticket.programId,
  });
  await watchDestructiveActivity();
  redirect(`/programs/${ticket.programId}`);
}
export async function setSlackUserBanned(
  slackUserId: string,
  banned: boolean,
  reason?: string,
) {
  await throwIfNoAuth();
  if (!(await isAdmin())) throw await denyAccess("setSlackUserBanned", "not_admin");

  const linkedUsers = await prisma.user.findMany({
    where: { slackUserId },
    select: { id: true, isAdmin: true },
  });
  if (linkedUsers.length === 0)
    throw new Error("User is not registered on Unified Help");
  if (linkedUsers.some((u) => u.isAdmin))
    throw new Error("Admins can't be banned");

  const trimmedReason = reason?.trim() || null;
  await prisma.user.updateMany({
    where: { slackUserId },
    data: banned
      ? { banned: true, banReason: trimmedReason, bannedAt: new Date() }
      : { banned: false, banReason: null, bannedAt: null },
  });
  if (banned) {
    await prisma.session.deleteMany({
      where: { userId: { in: linkedUsers.map((u) => u.id) } },
    });
  }

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  const slackUser = await prisma.slackUser.findUnique({
    where: { id: slackUserId },
    select: { username: true },
  });
  after(() =>
    notifyAdmins(
      `${slackUser?.username ?? slackUserId} was ${banned ? "banned" : "unbanned"} on Unified Help by <@${session?.user?.slackId}>${banned && trimmedReason ? ` (reason: ${trimmedReason})` : ""}.`,
    ),
  );
  await auditAction({
    action: banned ? "user.ban" : "user.unban",
    targetType: "slack_user",
    targetId: slackUserId,
    details: {
      reason: banned ? trimmedReason : null,
      userIds: linkedUsers.map((u) => u.id),
    },
  });
  if (banned) await watchDestructiveActivity();
  revalidatePath(`/profile/${slackUserId}`, "layout");
}

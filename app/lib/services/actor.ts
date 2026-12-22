import { prisma } from "../prisma";

// The person a service call acts on behalf of. The web app builds one from the
// session cookie; the MCP server builds one from the OAuth access token.
export type Actor = {
  userId: string;
  email: string;
  name: string;
  slackId: string | null;
  slackUserId: string | null;
  isAdmin: boolean;
  via: "web" | "mcp";
};

export class ServiceError extends Error {}

export async function getActorByUserId(
  userId: string,
  via: Actor["via"],
): Promise<Actor | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      slackId: true,
      slackUserId: true,
      isAdmin: true,
    },
  });
  if (!user) return null;
  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    slackId: user.slackId,
    slackUserId: user.slackUserId,
    isAdmin: user.isAdmin,
    via,
  };
}

export async function isHelperOf(actor: Actor, programId: string) {
  if (!actor.slackId) return false;
  const c = await prisma.slackUser.count({
    where: {
      id: actor.slackId,
      programs: { some: { id: programId } },
    },
  });
  return c > 0;
}

export async function isOrgOf(actor: Actor, programId: string) {
  if (actor.isAdmin) return true;
  const c = await prisma.program.count({
    where: {
      id: programId,
      usersOrganizing: { some: { id: actor.userId } },
    },
  });
  return c > 0;
}

export async function requireHelper(actor: Actor, programId: string) {
  if (!(await isHelperOf(actor, programId))) {
    throw new ServiceError("unauthorized");
  }
}

export async function requireOrg(actor: Actor, programId: string) {
  if (!(await isOrgOf(actor, programId))) {
    throw new ServiceError("unauthorized");
  }
}

export function requireAdmin(actor: Actor) {
  if (!actor.isAdmin) throw new ServiceError("unauthorized");
}

export function requireSlackId(actor: Actor): string {
  if (!actor.slackId) throw new ServiceError("unauthenticated");
  return actor.slackId;
}

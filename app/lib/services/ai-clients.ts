import { prisma } from "@/app/lib/prisma";

export type ConnectedAiClient = {
  clientId: string;
  name: string;
  redirectHosts: string[];
  firstConnectedAt: Date;
  lastUsedAt: Date | null;
  // A refresh token that hasn't expired yet: the client can keep acting as
  // the user without asking again.
  active: boolean;
};

function hostOf(uri: string) {
  try {
    const url = new URL(uri);
    return url.host || url.protocol;
  } catch {
    return uri;
  }
}

// Every MCP client the user has approved or that still holds a token for them.
export async function listConnectedAiClients(
  userId: string,
): Promise<ConnectedAiClient[]> {
  const [tokens, consents] = await Promise.all([
    prisma.oauthAccessToken.findMany({
      where: { userId },
      select: {
        clientId: true,
        createdAt: true,
        updatedAt: true,
        refreshTokenExpiresAt: true,
      },
    }),
    prisma.oauthConsent.findMany({
      where: { userId, consentGiven: true },
      select: { clientId: true, createdAt: true },
    }),
  ]);

  const clientIds = [
    ...new Set([...tokens, ...consents].map((r) => r.clientId)),
  ];
  if (clientIds.length === 0) return [];
  const apps = await prisma.oauthApplication.findMany({
    where: { clientId: { in: clientIds } },
    select: { clientId: true, name: true, redirectUrls: true },
  });

  const now = new Date();
  return apps
    .map((app) => {
      const own = tokens.filter((t) => t.clientId === app.clientId);
      const approvals = consents.filter((c) => c.clientId === app.clientId);
      const dates = [...own, ...approvals].map((r) => r.createdAt.getTime());
      const lastUsed = own.length
        ? Math.max(...own.map((t) => t.updatedAt.getTime()))
        : null;
      return {
        clientId: app.clientId,
        name: app.name || "Unnamed client",
        redirectHosts: [
          ...new Set(
            app.redirectUrls
              .split(",")
              .filter(Boolean)
              .map((u) => hostOf(u.trim())),
          ),
        ],
        firstConnectedAt: new Date(Math.min(...dates)),
        lastUsedAt: lastUsed ? new Date(lastUsed) : null,
        active: own.some((t) => t.refreshTokenExpiresAt > now),
      };
    })
    .sort(
      (a, b) =>
        (b.lastUsedAt ?? b.firstConnectedAt).getTime() -
        (a.lastUsedAt ?? a.firstConnectedAt).getTime(),
    );
}

// Deletes the user's tokens and approvals for one client. Access and refresh
// tokens live in the same row, so the client loses access immediately and
// has to ask (and get the consent screen) again. Only the user's own rows
// are touched; the client registration itself is shared and left alone.
export async function revokeAiClient(userId: string, clientId: string) {
  const [tokens, consents] = await prisma.$transaction([
    prisma.oauthAccessToken.deleteMany({ where: { userId, clientId } }),
    prisma.oauthConsent.deleteMany({ where: { userId, clientId } }),
  ]);
  return { revoked: tokens.count + consents.count > 0 };
}

export async function revokeAllAiClients(userId: string) {
  await prisma.$transaction([
    prisma.oauthAccessToken.deleteMany({ where: { userId } }),
    prisma.oauthConsent.deleteMany({ where: { userId } }),
  ]);
}

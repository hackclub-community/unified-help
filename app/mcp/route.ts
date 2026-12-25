import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { auth } from "@/app/lib/auth";
import { registerPrompts } from "@/app/lib/mcp/prompts";
import { limitToolCalls } from "@/app/lib/mcp/rate-limit";
import { registerTools } from "@/app/lib/mcp/tools";
import { getActorByUserId } from "@/app/lib/services/actor";

// Unified Help's MCP server. Clients connect to <BETTER_AUTH_URL>/mcp and
// sign in with OAuth (better-auth's mcp plugin); every tool acts as that user.
const handler = createMcpHandler(
  (server) => {
    registerTools(server);
    registerPrompts(server);
  },
  {
    serverInfo: { name: "unified-help", version: "1.0.0" },
    instructions:
      "Unified Help tracks Hack Club support tickets from Slack help channels. Tickets belong to programs (help channels); people who answer are helpers. Start with whoami to see your programs and access. Times in stats are in seconds. Replies post to Slack as the signed-in user, so only send replies the user has approved.",
  },
);

// withMcpAuth hands the same Request to the verifier and the handler, so the
// verifier can record which user a request belongs to for the rate limiter.
// Admins are not recorded, which exempts them from the limit.
const userByRequest = new WeakMap<Request, string>();

const authHandler = withMcpAuth(
  async (req) =>
    (await limitToolCalls(req, userByRequest.get(req))) ?? handler(req),
  async (req) => {
    const session = await auth.api
      .getMcpSession({ headers: req.headers })
      .catch(() => null);
    if (!session || !session.userId) return undefined;
    const actor = await getActorByUserId(session.userId, "mcp");
    if (actor && !actor.isAdmin) userByRequest.set(req, session.userId);
    return {
      token: session.accessToken,
      clientId: session.clientId,
      scopes: session.scopes ? session.scopes.split(" ") : [],
      expiresAt: Math.floor(
        new Date(session.accessTokenExpiresAt).getTime() / 1000,
      ),
      extra: { userId: session.userId },
    };
  },
  { required: true },
);

export { authHandler as GET, authHandler as POST, authHandler as DELETE };

import type { Metadata } from "next";
import { getSession } from "@/app/lib/session";
import { listConnectedAiClients } from "@/app/lib/services/ai-clients";
import NotLoggedIn from "@/app/ui/not-logged-in";
import AiClientsUI from "@/app/ui/ai-clients";

export const metadata: Metadata = {
  title: "AI clients",
  description:
    "Connect AI clients to Unified Help over MCP, and see or revoke the ones you've connected.",
};

export default async function AiClientsPage() {
  const session = await getSession();
  if (!session?.user?.id) return <NotLoggedIn />;

  const clients = await listConnectedAiClients(session.user.id);
  const baseUrl = (process.env["BETTER_AUTH_URL"] ?? "").replace(/\/+$/, "");

  return (
    <AiClientsUI
      mcpUrl={`${baseUrl}/mcp`}
      clients={clients.map((c) => ({
        ...c,
        firstConnectedAt: c.firstConnectedAt.toISOString(),
        lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
      }))}
    />
  );
}

"use client";
import { Alert, AlertIndicator, Button, Card, Chip, Tabs } from "@heroui/react";
import {
  BotIcon,
  CheckIcon,
  CopyIcon,
  PlugIcon,
  ShieldCheckIcon,
  TrashIcon,
} from "lucide-react";
import { useState, useTransition } from "react";
import { revokeAiClient, revokeAllAiClients } from "@/app/lib/actions";

type Client = {
  clientId: string;
  name: string;
  redirectHosts: string[];
  firstConnectedAt: string;
  lastUsedAt: string | null;
  active: boolean;
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-row items-start gap-2 rounded-xl bg-default p-3">
      <pre className="flex-1 min-w-0 overflow-x-auto font-mono text-xs whitespace-pre">
        {text}
      </pre>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label={`Copy ${label}`}
        onPress={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <CheckIcon width={16} /> : <CopyIcon width={16} />}
      </Button>
    </div>
  );
}

function SetupGuide({ mcpUrl }: { mcpUrl: string }) {
  const claudeCode = `claude mcp add --transport http unified-help ${mcpUrl}`;
  const vscode = JSON.stringify(
    { servers: { "unified-help": { type: "http", url: mcpUrl } } },
    null,
    2,
  );
  const cursor = JSON.stringify(
    { mcpServers: { "unified-help": { url: mcpUrl } } },
    null,
    2,
  );

  return (
    <Card>
      <Card.Header className="flex flex-row items-center gap-2">
        <PlugIcon width={20} />
        <Card.Title className="text-lg font-bold">Unified Help MCP</Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        <Alert status="warning">
          <AlertIndicator />
          <Alert.Content>
            <Alert.Title>Warning:</Alert.Title>
            Unified Help MCP is in experimental stage. We cannot guarantee that
            this will work, and you are responsible for what you do with MCP.
          </Alert.Content>
        </Alert>
        <p>
          Unified Help has an MCP server, so AI clients can read tickets and
          stats and handle tickets for you. Add this URL as a remote MCP server
          (Streamable HTTP):
        </p>
        <CopyBlock text={mcpUrl} label="MCP server URL" />
        <Tabs aria-label="Client setup instructions">
          <Tabs.ListContainer>
            <Tabs.List>
              <Tabs.Tab id="claude">
                Claude
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="claude-code">
                Claude Code
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="vscode">
                VS Code
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="cursor">
                Cursor
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
          <Tabs.Panel id="claude" className="flex flex-col gap-2 pt-3">
            <ol className="list-decimal pl-5 flex flex-col gap-1">
              <li>
                In Claude (web or desktop), open{" "}
                <span className="font-bold">Settings → Connectors</span>.
              </li>
              <li>
                Choose <span className="font-bold">Add custom connector</span>,
                name it Unified Help and paste the URL above.
              </li>
              <li>
                Select <span className="font-bold">Connect</span>, sign in with
                Hack Club and approve the request.
              </li>
            </ol>
          </Tabs.Panel>
          <Tabs.Panel id="claude-code" className="flex flex-col gap-2 pt-3">
            <p>Run this, then use /mcp in Claude Code to sign in:</p>
            <CopyBlock text={claudeCode} label="Claude Code command" />
          </Tabs.Panel>
          <Tabs.Panel id="vscode" className="flex flex-col gap-2 pt-3">
            <p>
              Add this to <code>.vscode/mcp.json</code> (or your user MCP
              configuration), then start the server and sign in when asked:
            </p>
            <CopyBlock text={vscode} label="VS Code configuration" />
          </Tabs.Panel>
          <Tabs.Panel id="cursor" className="flex flex-col gap-2 pt-3">
            <p>
              Add this to <code>~/.cursor/mcp.json</code>, then select{" "}
              <span className="font-bold">Connect</span> in Cursor&apos;s MCP
              settings and sign in:
            </p>
            <CopyBlock text={cursor} label="Cursor configuration" />
          </Tabs.Panel>
        </Tabs>
        <div className="flex flex-col gap-1 text-muted">
          <p>
            Every client acts as you, with your normal Unified Help permissions.
            You&apos;ll always see an approval screen naming the client and
            where access is sent; only approve clients you&apos;re connecting
            yourself.
          </p>
          <p>
            AI clients can only reply in Slack in programs whose organizers have
            turned on &quot;Allow replies from AI clients&quot; in the program
            settings.
          </p>
        </div>
      </Card.Content>
    </Card>
  );
}

function ClientRow({ client }: { client: Client }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  return (
    <div className="flex flex-col md:flex-row md:items-center gap-2 py-3 border-b border-default last:border-b-0">
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <div className="flex flex-row items-center gap-2">
          <BotIcon width={16} />
          <p className="font-bold truncate">{client.name}</p>
          <Chip size="sm" color={client.active ? "success" : "default"}>
            {client.active ? "Has access" : "Expired"}
          </Chip>
        </div>
        <p className="text-muted break-all">
          Sends access to {client.redirectHosts.join(", ") || "unknown"}
        </p>
        <p className="text-muted">
          Connected {dateFormat.format(new Date(client.firstConnectedAt))}
          {client.lastUsedAt &&
            ` · Last token refresh ${dateFormat.format(new Date(client.lastUsedAt))}`}
        </p>
        {error && (
          <p className="text-danger">Couldn&apos;t revoke. Try again.</p>
        )}
      </div>
      <Button
        variant="danger-soft"
        isPending={isPending}
        onPress={() =>
          startTransition(async () => {
            setError(false);
            try {
              await revokeAiClient(client.clientId);
            } catch {
              setError(true);
            }
          })
        }
      >
        <TrashIcon width={16} /> Revoke
      </Button>
    </div>
  );
}

export default function AiClientsUI({
  mcpUrl,
  clients,
}: {
  mcpUrl: string;
  clients: Client[];
}) {
  const [isPending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-4 p-4 w-full flex-1 min-h-0 overflow-y-auto">
      <div className="flex flex-col gap-4 w-full max-w-3xl mx-auto">
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-bold">AI clients</h2>
          <p className="text-muted">
            Connect AI clients to Unified Help, and see or revoke the ones that
            can act as you.
          </p>
        </div>

        <SetupGuide mcpUrl={mcpUrl} />

        <Card>
          <Card.Header className="flex flex-row items-center gap-2">
            <ShieldCheckIcon width={20} />
            <Card.Title className="text-lg font-bold flex-1">
              Connected clients
            </Card.Title>
            {clients.length > 1 && (
              <Button
                size="sm"
                variant="danger-soft"
                isPending={isPending}
                onPress={() =>
                  startTransition(async () => {
                    await revokeAllAiClients();
                  })
                }
              >
                Revoke all
              </Button>
            )}
          </Card.Header>
          <Card.Content>
            {clients.length === 0 ? (
              <p className="text-muted">
                No AI clients are connected to your account.
              </p>
            ) : (
              <div className="flex flex-col">
                {clients.map((c) => (
                  <ClientRow key={c.clientId} client={c} />
                ))}
              </div>
            )}
          </Card.Content>
        </Card>
      </div>
    </div>
  );
}

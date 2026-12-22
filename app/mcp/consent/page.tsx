import type { Metadata } from "next";
import { TriangleAlertIcon } from "lucide-react";
import { prisma } from "@/app/lib/prisma";
import { getSession } from "@/app/lib/session";
import NotLoggedIn from "@/app/ui/not-logged-in";
import ConsentButtons from "./consent-buttons";

export const metadata: Metadata = {
  title: "Allow AI client access",
};

type PendingAuthorization = {
  clientId: string;
  redirectURI: string;
  userId: string;
  requireConsent: boolean;
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full h-full p-4 items-center justify-center flex gap-4 bg-radial-[at_25%_25%] dark:from-[#3e0e15] light:from-[#ec3750] to-transparent to-75%">
      <div className="flex flex-col gap-4 max-w-md">{children}</div>
    </div>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <Shell>
      <TriangleAlertIcon className="text-orange-500" />
      <p className="font-bold text-2xl">This request can&apos;t be approved</p>
      <p>{message} Start connecting from your AI client again.</p>
    </Shell>
  );
}

// better-auth's mcp plugin sends every authorization here (consent is forced
// in app/lib/auth.ts). Nothing is issued to the client until the user
// approves on this page.
export default async function McpConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ consent_code?: string; client_id?: string }>;
}) {
  const session = await getSession();
  if (!session?.user?.id) return <NotLoggedIn />;

  const { consent_code: consentCode } = await searchParams;
  if (!consentCode)
    return <Problem message="The request is missing its code." />;

  const verification = await prisma.verification.findFirst({
    where: { identifier: consentCode },
  });
  let pending: PendingAuthorization | null = null;
  try {
    pending = verification ? JSON.parse(verification.value) : null;
  } catch {
    pending = null;
  }
  if (
    !verification ||
    !pending ||
    verification.expiresAt < new Date() ||
    !pending.requireConsent
  ) {
    return <Problem message="The request has expired or was already used." />;
  }
  // The code was created for whoever was signed in when the client started
  // the flow; refuse it for anyone else.
  if (pending.userId !== session.user.id) {
    return (
      <Problem message="This request was started by a different account." />
    );
  }

  const client = await prisma.oauthApplication.findUnique({
    where: { clientId: pending.clientId },
    select: { name: true, disabled: true },
  });
  if (!client || client.disabled) {
    return <Problem message="The AI client is unknown or disabled." />;
  }

  let redirectHost = pending.redirectURI;
  let isLoopback = false;
  try {
    const url = new URL(pending.redirectURI);
    redirectHost = url.host || url.protocol;
    isLoopback = LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    // keep the raw URI
  }

  return (
    <Shell>
      <TriangleAlertIcon className="text-orange-500" />
      <p className="font-bold text-2xl">
        Allow an AI client to use Unified Help as you?
      </p>
      <div className="flex flex-col gap-1">
        <p>
          A client calling itself{" "}
          <span className="font-bold">{client.name || "Unnamed client"}</span>{" "}
          wants access to your Unified Help account. You&apos;re signed in as{" "}
          <span className="font-bold">{session.user.name}</span>.
        </p>
        <p>
          If you approve, access is sent to{" "}
          <code className="font-bold break-all">{redirectHost}</code>
          {isLoopback ? " (an app on this computer)." : "."}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <p className="font-bold">
          It will be able to read tickets, internal notes and stats you can see.
        </p>
      </div>
      <p className="text-muted">
        Only approve if you just started connecting an AI client yourself and
        you recognize where access is being sent. If you didn&apos;t, deny.
      </p>
      <p className="text-muted">
        Warning: Unified Help MCP is in early alpha. Use with caution.
      </p>
      <ConsentButtons consentCode={consentCode} />
    </Shell>
  );
}

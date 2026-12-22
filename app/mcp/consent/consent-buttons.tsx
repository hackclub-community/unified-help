"use client";
import { Button } from "@heroui/react";
import { CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";

// Sends the decision to better-auth's consent endpoint, which returns where
// to send the browser: the client with a code, or with access_denied.
export default function ConsentButtons({
  consentCode,
}: {
  consentCode: string;
}) {
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(accept: boolean) {
    setPending(accept ? "allow" : "deny");
    setError(null);
    try {
      const res = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accept, consent_code: consentCode }),
      });
      const data = (await res.json().catch(() => null)) as {
        redirectURI?: string;
      } | null;
      if (!res.ok || !data?.redirectURI) throw new Error();
      window.location.href = data.redirectURI;
    } catch {
      setPending(null);
      setError(
        "Something went wrong. Start connecting from your AI client again.",
      );
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-row gap-2">
        <Button
          onClick={() => decide(true)}
          isPending={pending === "allow"}
          isDisabled={pending !== null}
        >
          <CheckIcon /> Allow
        </Button>
        <Button
          variant="secondary"
          onClick={() => decide(false)}
          isPending={pending === "deny"}
          isDisabled={pending !== null}
        >
          <XIcon /> Deny
        </Button>
      </div>
      {error && <p className="text-danger">{error}</p>}
    </div>
  );
}

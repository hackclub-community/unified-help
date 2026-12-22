import type { Metadata } from "next";
import { BotIcon } from "lucide-react";
import SignInButton from "@/app/ui/sign-in-button";

export const metadata: Metadata = {
  title: "Connect an AI client",
};

// better-auth's mcp plugin sends MCP clients here when the user isn't signed
// in. After the Hack Club sign-in completes, the plugin resumes the OAuth
// authorization and redirects back to the client on its own.
export default function McpLoginPage() {
  return (
    <div className="w-full h-full p-4 items-center justify-center flex gap-4 bg-radial-[at_25%_25%] dark:from-[#3e0e15] light:from-[#ec3750] to-transparent to-75%">
      <div className="flex flex-col gap-4">
        <BotIcon className="text-orange-500" />
        <p className="font-bold text-2xl">Connect an AI client</p>
        <p className="max-w-96">
          An AI client wants to use Unified Help as you. Sign in to let it read
          tickets and stats and act on tickets with your permissions. Replies
          it sends are posted to Slack as you.
        </p>
        <SignInButton>Sign in with Hack Club</SignInButton>
      </div>
    </div>
  );
}

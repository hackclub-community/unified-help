import { oAuthDiscoveryMetadata } from "better-auth/plugins";
import { auth } from "@/app/lib/auth";

// RFC 8414 authorization server metadata served by better-auth's mcp plugin.
export const GET = oAuthDiscoveryMetadata(auth);

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}

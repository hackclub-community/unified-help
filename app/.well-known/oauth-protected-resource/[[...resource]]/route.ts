import { oAuthProtectedResourceMetadata } from "better-auth/plugins";
import { auth } from "@/app/lib/auth";

// RFC 9728 metadata for the MCP endpoint. Clients may request it at the root
// or suffixed with the resource path (/.well-known/oauth-protected-resource/mcp).
export const GET = oAuthProtectedResourceMetadata(auth);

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

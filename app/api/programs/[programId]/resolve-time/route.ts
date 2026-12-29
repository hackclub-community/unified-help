import { getResolveTime, getUserAuthStatus } from "@/app/lib/data";
import { parseActivityRange } from "@/app/lib/activity-range";
import { jsonResponse } from "@/app/lib/tools";

import { type NextRequest } from "next/server";

export async function GET(
  req: NextRequest,
  ctx: RouteContext<"/api/programs/[programId]/resolve-time">,
) {
  const { programId } = await ctx.params;
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const range = parseActivityRange(params.get("oldest"), params.get("newest"));
  if (!range.ok) {
    return jsonResponse(
      { status: "Bad Request", message: range.error },
      { status: 400 },
    );
  }
  const oldestDate = range.oldest;
  const newestDate = range.newest;
  const resolveTime = await getResolveTime(programId, oldestDate, newestDate);
  if (resolveTime === false) {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }
  return jsonResponse(resolveTime);
}

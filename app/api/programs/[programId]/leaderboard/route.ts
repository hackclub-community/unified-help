import { ITEMS_PER_PAGE } from "@/app/lib/constants";
import { getResolvedTicketsCount, getUserAuthStatus } from "@/app/lib/data";
import { jsonResponse } from "@/app/lib/tools";

import { type NextRequest } from "next/server";

const COUNT_SORT_FIELDS = [
  "createdTickets",
  "assignedTickets",
  "resolvedTickets",
] as const;
type CountSortField = (typeof COUNT_SORT_FIELDS)[number];
const isCountSortField = (field: string): field is CountSortField =>
  (COUNT_SORT_FIELDS as readonly string[]).includes(field);

export async function GET(
  req: NextRequest,
  ctx: RouteContext<"/api/programs/[programId]/leaderboard">,
) {
  const { programId } = await ctx.params;
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const oldest = params.get("oldest");
  const newest = params.get("newest");
  const order = params.get("order") ?? "assignedTickets.desc";
  const page = Number(params.get("page")) || 1;

  let oldestDate;
  if (oldest) {
    oldestDate = new Date(Number(oldest));
  } else {
    oldestDate = new Date("2000-01-01T00:00:00Z");
  }
  let newestDate;
  if (newest) {
    newestDate = new Date(Number(newest));
  } else {
    newestDate = new Date();
  }

  const users = await getResolvedTicketsCount(
    programId,
    oldestDate,
    newestDate,
  );

  // a program has a small helper list, so sorting and paging happen here
  const field = order.split(".")[0];
  const dir = order.split(".")[1] === "asc" ? 1 : -1;
  const sortField =
    field === "username" || isCountSortField(field) ? field : "assignedTickets";
  users.sort((a, b) => {
    const diff =
      sortField === "username"
        ? a.username.localeCompare(b.username)
        : a._count[sortField] - b._count[sortField];
    return diff * dir;
  });

  return jsonResponse({
    users: users.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE),
    total: users.length,
  });
}

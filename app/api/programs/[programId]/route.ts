import { ITEMS_PER_PAGE } from "@/app/lib/constants";
import { getUserAuthStatus } from "@/app/lib/data";
import { prisma } from "@/app/lib/prisma";
import { getSession } from "@/app/lib/session";
import { jsonResponse } from "@/app/lib/tools";
import { getTabWhere, parseTicketTab } from "@/app/lib/ticket-tabs";
import { Prisma } from "@/generated/prisma/client";
import { type NextRequest } from "next/server";

export async function GET(
  req: NextRequest,
  ctx: RouteContext<"/api/programs/[programId]">,
) {
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthenticated" }, { status: 401 });
  }
  const { programId } = await ctx.params;
  const id = programId !== "all" ? programId : undefined;
  const params = req.nextUrl.searchParams;
  const session = await getSession();
  const tab = parseTicketTab(params.get("tab")) ?? "all";
  const tabWhere = getTabWhere(tab, session?.user.slackId ?? null);
  const searchTerm = params.get("searchTerm");
  const assigneeIds = params.get("assigneeIds")?.split(",");
  const tagIds = params.get("tagIds")?.split(",");
  const statuses = params.get("statuses")?.split(",").map(Number) as number[];
  const order = params.get("order") ?? "dateCreated.asc";
  const page = params.get("page");

  // order is either "field.direction" (global search) or a bare direction (ticket sidebar)
  const [field, direction] = order.includes(".")
    ? order.split(".")
    : [undefined, order];

  // coded by claude
  const dir: Prisma.SortOrder = direction === "desc" ? "desc" : "asc";

  const orderByMap: Record<string, Prisma.TicketOrderByWithRelationInput> = {
    program: { program: { name: dir } },
    dateCreated: { dateCreated: dir },
    status: { status: dir },
    frt: { responseTime: dir },
    resolveTime: { resolveTime: dir },
  };

  const orderBy: Prisma.TicketOrderByWithRelationInput =
    (field && orderByMap[field]) || { dateCreated: dir };

  const filters: Prisma.TicketWhereInput[] = [];
  if (searchTerm && searchTerm.length > 0) {
    filters.push({ message: { contains: searchTerm, mode: "insensitive" } });
  }
  if (tabWhere) {
    filters.push(tabWhere);
  } else {
    if (assigneeIds && assigneeIds[0].length > 0) {
      filters.push({ assignees: { some: { id: { in: assigneeIds } } } });
    }
    if (statuses?.length > 0) {
      filters.push({ status: { in: statuses } });
    }
  }
  if (tagIds && tagIds[0].length > 0) {
    filters.push({ tag: { some: { id: { in: tagIds } } } });
  }

  const tickets = await prisma.ticket.findMany({
    where: {
      programId: id,
      ...(filters.length ? { AND: filters } : {}),
    }, // end of Claude code
    include: {
      slackUser: true,
      assignees: true,
      program: true,
      resolver: true,
      firstResponseUser: true,
      tag: true,
      _count: {
        select: {
          replies: true,
        },
      },
    },
    orderBy,
    skip: ((Number(page) || 1) - 1) * ITEMS_PER_PAGE,
    take: ITEMS_PER_PAGE,
  });
  const count = await prisma.ticket.count({
    where: {
      programId: id,
      ...(filters.length ? { AND: filters } : {}),
    },
  });
  if (!tickets)
    return jsonResponse({ status: "Not found" }, { status: 404 });
  return jsonResponse(
    {
      tickets: tickets,
      total: count,
    },
  );
}

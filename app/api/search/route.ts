import { getUserAuthStatus } from "@/app/lib/data";
import { prisma } from "@/app/lib/prisma";
import { jsonResponse } from "@/app/lib/tools";
import { Prisma } from "@/generated/prisma/client";
import { type NextRequest } from "next/server";

const SIDEBAR_RESULT_LIMIT = 5;

export async function GET(req: NextRequest) {
  const authStatus = await getUserAuthStatus();
  if (authStatus.status === "unauthenticated") {
    return jsonResponse({ status: "Unauthenticated" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const searchTerm = params.get("searchTerm")?.trim() ?? "";
  const programId = params.get("programId");
  const scopedProgramId =
    programId && programId !== "all" ? programId : undefined;

  if (searchTerm.length === 0) {
    return jsonResponse({ tickets: [], users: [] });
  }

  const [tickets, users, programs] = await Promise.all([
    prisma.ticket.findMany({
      where: {
        programId: scopedProgramId,
        OR: [
          { id: searchTerm },
          { message: { contains: searchTerm, mode: "insensitive" } },
        ],
      },
      include: {
        slackUser: true,
        program: true,
      },
      orderBy: { dateCreated: "desc" },
      take: SIDEBAR_RESULT_LIMIT,
    }),
    prisma.slackUser.findMany({
      where: {
        isBot: false,
        OR: [
          { id: searchTerm },
          { username: { contains: searchTerm, mode: "insensitive" } },
        ],
        ...(scopedProgramId
          ? { programs: { some: { id: scopedProgramId } } }
          : {}),
      } satisfies Prisma.SlackUserWhereInput,
      orderBy: { username: "asc" },
      take: SIDEBAR_RESULT_LIMIT,
    }),
    prisma.program.findMany({
      where: { name: { contains: searchTerm, mode: "insensitive" } },
      orderBy: { name: "asc" },
      take: SIDEBAR_RESULT_LIMIT,
    }),
  ]);

  return jsonResponse({ tickets, users, programs });
}

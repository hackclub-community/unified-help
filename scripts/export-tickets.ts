import "dotenv/config";
import path from "node:path";
import ExcelJS from "exceljs";
import { prisma } from "../app/lib/prisma";

// Excel caps a single cell at 32,767 characters.
const EXCEL_CELL_LIMIT = 32767;

const STATUS_LABELS: Record<number, string> = {
  0: "Open",
  1: "Assigned",
  2: "Resolved",
};

function printUsage() {
  console.log(`Usage: pnpm export-tickets <programId> [--out <file.xlsx>]

Exports every ticket in a program to an .xlsx spreadsheet.

Arguments:
  <programId>        ID of the program to export (required)

Options:
  --out <file.xlsx>  Output path (default: ./tickets-<programName>-<date>.xlsx)
  -h, --help         Show this help`);
}

function parseArgs(argv: string[]) {
  let programId: string | undefined;
  let out: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      printUsage();
      process.exit(0);
    }
    if (arg === "--out") {
      out = argv[++i];
      if (!out) throw new Error("--out requires a file path");
      continue;
    }
    if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    if (programId) throw new Error(`Unexpected extra argument: ${arg}`);
    programId = arg;
  }

  if (!programId) {
    printUsage();
    process.exit(1);
  }
  return { programId, out };
}

function safeFileSegment(s: string) {
  return s.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

function clampText(value: string) {
  return value.length > EXCEL_CELL_LIMIT
    ? value.slice(0, EXCEL_CELL_LIMIT - 1) + "…"
    : value;
}

function secondsOrBlank(n: number | null | undefined) {
  return n && n !== 0 ? Math.round(n * 100) / 100 : null;
}

async function main() {
  const { programId, out } = parseArgs(process.argv.slice(2));

  const program = await prisma.program.findUnique({
    where: { id: programId },
    select: { id: true, name: true },
  });
  if (!program) {
    throw new Error(`No program found with id "${programId}"`);
  }

  console.log(`Exporting tickets for "${program.name}" (${program.id})...`);

  const tickets = await prisma.ticket.findMany({
    where: { programId: program.id },
    orderBy: { dateCreated: "asc" },
    include: {
      slackUser: { select: { username: true, id: true } },
      resolver: { select: { username: true, id: true } },
      firstResponseUser: { select: { username: true, id: true } },
      assignees: { select: { username: true, id: true } },
      tag: { select: { name: true } },
      _count: { select: { replies: true, inotes: true } },
    },
  });

  console.log(`Found ${tickets.length} ticket(s).`);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "unified-help export-tickets";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Tickets");
  sheet.columns = [
    { header: "Ticket ID", key: "id", width: 38 },
    { header: "Message ID", key: "messageId", width: 18 },
    { header: "Status", key: "status", width: 12 },
    { header: "Created", key: "dateCreated", width: 22 },
    { header: "Indexed", key: "dateIndexed", width: 22 },
    { header: "Author", key: "author", width: 24 },
    { header: "Author Slack ID", key: "authorId", width: 16 },
    { header: "Assignees", key: "assignees", width: 32 },
    { header: "Assigned At", key: "assignDate", width: 22 },
    { header: "Resolver", key: "resolver", width: 24 },
    { header: "Resolved At", key: "resolveDate", width: 22 },
    { header: "First Responder", key: "firstResponder", width: 24 },
    { header: "Response Time (s)", key: "responseTime", width: 18 },
    { header: "Resolve Time (s)", key: "resolveTime", width: 18 },
    { header: "Tags", key: "tags", width: 24 },
    { header: "Replies", key: "replies", width: 10 },
    { header: "Internal Notes", key: "inotes", width: 14 },
    { header: "Message", key: "message", width: 80 },
  ];

  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE5E7EB" },
  };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: sheet.columnCount },
  };

  for (const t of tickets) {
    sheet.addRow({
      id: t.id,
      messageId: t.messageId,
      status: STATUS_LABELS[t.status] ?? `Unknown (${t.status})`,
      dateCreated: t.dateCreated,
      dateIndexed: t.dateIndexed,
      author: t.slackUser.username,
      authorId: t.slackUser.id,
      assignees: t.assignees.map((a) => a.username).join(", "),
      assignDate: t.assignDate,
      resolver: t.resolver?.username ?? null,
      resolveDate: t.resolveDate,
      firstResponder: t.firstResponseUser?.username ?? null,
      responseTime: secondsOrBlank(t.responseTime),
      resolveTime: secondsOrBlank(t.resolveTime),
      tags: t.tag.map((tag) => tag.name).join(", "),
      replies: t._count.replies,
      inotes: t._count.inotes,
      message: clampText(t.message),
    });
  }

  for (const key of ["dateCreated", "dateIndexed", "assignDate", "resolveDate"]) {
    sheet.getColumn(key).numFmt = "yyyy-mm-dd hh:mm:ss";
  }
  sheet.getColumn("message").alignment = { wrapText: true, vertical: "top" };

  const outPath =
    out ??
    path.resolve(
      `tickets-${safeFileSegment(program.name) || program.id}-${new Date()
        .toISOString()
        .slice(0, 10)}.xlsx`,
    );

  await workbook.xlsx.writeFile(outPath);
  console.log(`Wrote ${tickets.length} ticket(s) to ${outPath}`);
}

main()
  .catch((err) => {
    console.error(
      "Export failed:",
      err instanceof Error ? err.message : err,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

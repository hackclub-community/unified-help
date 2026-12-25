import { Button, Table } from "@heroui/react";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { auth } from "@/app/lib/auth";
import { getAuditLogs, getUser, isAdmin } from "@/app/lib/data";
import NotLoggedIn from "@/app/ui/not-logged-in";
import Unauthorized from "@/app/ui/unauthorized";

export const metadata: Metadata = {
  title: "Audit logs",
  description: "View audit logs for program and admin changes on Unified Help.",
};

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  let user;
  if (session?.user.id) user = await getUser(session?.user.id);
  if (!user) return <NotLoggedIn />;
  if (!(await isAdmin())) return <Unauthorized />;

  const { page: pageParam } = await searchParams;
  const requestedPage = Math.max(1, Number(pageParam) || 1);

  const { logs, total, pageSize } = await getAuditLogs(requestedPage);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  return (
    <div className="flex flex-col gap-2 px-12 py-4 w-full flex-1 min-h-0 overflow-y-auto">
      <h2 className="text-lg font-bold">Audit logs</h2>
      <p>
        Program changes and admin actions, newest first. {total} entr
        {total === 1 ? "y" : "ies"} total.
      </p>
      <Table>
        <Table.ScrollContainer>
          <Table.Content aria-label="Audit logs">
            <Table.Header className="sticky top-0 z-10 bg-surface-secondary">
              <Table.Column isRowHeader>Time</Table.Column>
              <Table.Column>Actor</Table.Column>
              <Table.Column>Action</Table.Column>
              <Table.Column>Target</Table.Column>
              <Table.Column>Program</Table.Column>
              <Table.Column>Details</Table.Column>
            </Table.Header>
            <Table.Body
              renderEmptyState={() => (
                <span className="text-sm text-muted">No audit logs yet</span>
              )}
            >
              <Table.Collection items={logs}>
                {(l) => (
                  <Table.Row key={l.id}>
                    <Table.Cell>
                      {new Date(l.createdAt).toLocaleString()}
                    </Table.Cell>
                    <Table.Cell>
                      {l.actorName ?? l.actorSlackId ?? "System"}
                    </Table.Cell>
                    <Table.Cell>
                      <code>{l.action}</code>
                    </Table.Cell>
                    <Table.Cell>
                      {l.targetType}
                      {l.targetId && (
                        <span className="text-muted"> {l.targetId}</span>
                      )}
                    </Table.Cell>
                    <Table.Cell>{l.programName ?? l.programId ?? "-"}</Table.Cell>
                    <Table.Cell>
                      {l.details ? (
                        <code className="text-xs whitespace-pre-wrap break-all">
                          {JSON.stringify(l.details)}
                        </code>
                      ) : (
                        "-"
                      )}
                    </Table.Cell>
                  </Table.Row>
                )}
              </Table.Collection>
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
      <div className="flex flex-row items-center gap-4">
        {page > 1 ? (
          <Link href={`/dashboard/admin/logs?page=${page - 1}`}>
            <Button>
              <ArrowLeftIcon />
              Previous
            </Button>
          </Link>
        ) : (
          <Button isDisabled>
            <ArrowLeftIcon />
            Previous
          </Button>
        )}
        <span className="text-muted">
          Page {page} of {totalPages}
        </span>
        {page < totalPages ? (
          <Link href={`/dashboard/admin/logs?page=${page + 1}`}>
            <Button>
              Next
              <ArrowRightIcon />
            </Button>
          </Link>
        ) : (
          <Button isDisabled>
            Next
            <ArrowRightIcon />
          </Button>
        )}
      </div>
    </div>
  );
}

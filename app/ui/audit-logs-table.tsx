"use client";
import { EmptyState, Table } from "@heroui/react";
import { CircleQuestionMarkIcon } from "lucide-react";

export type AuditLogRow = {
  id: string;
  createdAt: Date;
  actorName: string | null;
  actorSlackId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  programName: string | null;
  programId: string | null;
  details: unknown;
};

export default function AuditLogsTable({ logs }: { logs: AuditLogRow[] }) {
  return (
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
              <EmptyState className="flex h-full w-full flex-col items-center justify-center gap-4 text-center">
                <CircleQuestionMarkIcon className="text-muted" />
                <span className="text-sm text-muted">No audit logs yet</span>
              </EmptyState>
            )}
          >
            <Table.Collection items={logs}>
              {(l) => (
                <Table.Row key={l.id}>
                  <Table.Cell>{new Date(l.createdAt).toLocaleString()}</Table.Cell>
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
  );
}

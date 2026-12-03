import { Avatar, Chip } from "@heroui/react";
import Link from "next/link";
import { FileIcon } from "lucide-react";
import SlackMessage from "./slack-message";
import { SlackAttachment } from "../lib/types";

function safeExternalHref(url: string): string {
  try {
    return new URL(url).protocol === "https:" ? url : "#";
  } catch {
    return "#";
  }
}

function timeAgo(date: Date): string {
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, secs] of units) {
    if (Math.abs(seconds) >= secs) {
      return rtf.format(Math.round(seconds / secs), unit);
    }
  }
  return rtf.format(seconds, "second");
}

export default function Post({
  username,
  message,
  slackId,
  op = false,
  isHelper = false,
  internal = false,
  mine = false,
  dateCreated,
  programId,
  attachments,
}: {
  username: string;
  message: string;
  slackId: string;
  op?: boolean;
  isHelper?: boolean;
  internal?: boolean;
  mine?: boolean;
  dateCreated: Date;
  programId: string;
  attachments?: SlackAttachment[];
}) {
  const alignRight = mine;
  const profileHref = `/profile/${slackId}/program/${programId}`;
  const date = new Date(dateCreated);

  const bubble = (
    <div
      className={`flex min-w-0 max-w-full flex-col gap-2 break-words rounded-3xl px-4 py-3 ${
        alignRight
          ? "bg-accent text-accent-foreground"
          : "bg-default text-default-foreground"
      } ${internal ? "border-2 border-dashed border-muted" : ""}`}
    >
      <SlackMessage text={message} />
      {attachments && attachments.length > 0 && (
        <div className="flex flex-col gap-2">
          {attachments.map((attachment) => {
            const href =
              attachment.proxyUrl ??
              safeExternalHref(
                attachment.permalinkPublic ||
                  attachment.permalink ||
                  attachment.urlPrivate,
              );

            if (attachment.isImage && attachment.thumbProxyUrl) {
              return (
                <a
                  key={attachment.id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-fit"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={attachment.thumbProxyUrl}
                    alt={attachment.title}
                    className="max-w-xs rounded-md border border-default-200"
                  />
                </a>
              );
            }

            return (
              <a
                key={attachment.id}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 w-fit p-2 rounded-md border border-default-200 hover:bg-default-100"
              >
                <FileIcon size={16} />
                <span className="truncate max-w-xs">
                  {attachment.title || attachment.name}
                </span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );

  const meta = (
    <div
      className={`flex flex-row flex-wrap items-center gap-2 px-1 text-sm text-muted ${
        alignRight ? "justify-end" : ""
      }`}
    >
      <Link href={profileHref}>
        <p className="font-medium">{username}</p>
      </Link>
      {op && (
        <Chip variant="primary" color="accent">
          OP
        </Chip>
      )}
      {isHelper && !internal && (
        <Chip variant="primary" color="success">
          Helper
        </Chip>
      )}
      {internal && <Chip>Internal note</Chip>}
      <time dateTime={date.toISOString()} title={date.toLocaleString()}>
        {timeAgo(date)}
      </time>
    </div>
  );

  const content = alignRight ? (
    <div className="flex w-full min-w-0 max-w-[80%] ml-auto flex-col items-end gap-1">
      {bubble}
      {meta}
    </div>
  ) : (
    <div className="flex min-w-0 flex-row items-start gap-3">
      <Link href={profileHref} className="shrink-0">
        <Avatar>
          <Avatar.Image
            src={`https://cachet.dunkirk.sh/users/${slackId}/r`}
            alt="Profile picture"
          />
          <Avatar.Fallback>{username.substring(0, 1)}</Avatar.Fallback>
        </Avatar>
      </Link>
      <div className="flex min-w-0 max-w-[80%] flex-col items-start gap-1">
        {bubble}
        {meta}
      </div>
    </div>
  );

  return content;
}

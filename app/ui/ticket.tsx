"use client";

import { fetcher } from "@/app/lib/swr";
import {
  Avatar,
  Card,
  Checkbox,
  Chip,
  Button,
  ButtonGroup,
  Tooltip,
  Alert,
  Dropdown,
  toast,
  TextArea,
  Spinner,
  Skeleton,
} from "@heroui/react";
import {
  CheckIcon,
  ArrowDownIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  CircleIcon,
  ClockIcon,
  HashIcon,
  PlusIcon,
  RefreshCwIcon,
  ReplyIcon,
  SendIcon,
  SquareArrowOutUpRightIcon,
  TagIcon,
  TrashIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  XIcon,
} from "lucide-react";
import useSWR from "swr";
import {
  INoteWithSlackUser,
  ProgramWithAssignees,
  SlackAttachment,
  TicketWithReplies,
} from "../lib/types";
import Post from "./post";
import { getShortTitle, timeAgo } from "../lib/tools";
import Link from "next/link";
import {
  REFRESH_INTERVAL,
  RESOLVE_MACROS,
  MANAGED_PROGRAM_MACROS,
} from "../lib/constants";
import {
  connectTag,
  disconnectTag,
  postINote,
  reindexTicket,
  replyToTicket,
  resolveTicket,
  reopenTicket,
  resolveTicketWithMacro,
  deleteTicket,
  assignTicketToHelper,
  unassignTicketUser,
} from "../lib/actions";
import { Fragment, useEffect, useRef, useState } from "react";
import { SlackUser } from "@/generated/prisma/browser";
import { authClient } from "../lib/auth-client";
import { FaSlack } from "react-icons/fa";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useTicketList } from "../lib/ticket-list-context";
import { useLocalStorageFlag } from "../lib/use-local-storage-flag";
import TicketNavigationBar from "./ticket-navigation-bar";
import {
  searchSlackChannels,
  searchSlackUsers,
} from "../lib/resolve-slack-entity";

const AUTO_ADVANCE_STORAGE_KEY = "ticket-auto-advance";

type PendingMessage = {
  id: string;
  ticketId: string;
  programId: string;
  text: string;
  internal: boolean;
  resolve: boolean;
  dateCreated: Date;
};

type MentionOption = {
  kind: "user" | "channel";
  id: string;
  name: string;
  detail?: string;
};

type MentionState = {
  trigger: "@" | "#";
  query: string;
  // Offsets of the trigger character and the caret in the message text.
  start: number;
  end: number;
};

// Matches an "@" or "#" starting a word, with the partial name typed after it.
const MENTION_TRIGGER_RE = /(^|\s)([@#])([^\s@#<>]*)$/;

// Swaps the "@name" / "#name" labels inserted from the mention menu for Slack's
// mention syntax, so the text is stored and posted as real mentions.
function expandMentions(text: string, tokens: Map<string, string>) {
  if (tokens.size === 0) return text;
  const labels = [...tokens.keys()]
    .sort((a, b) => b.length - a.length)
    .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?:${labels.join("|")})(?![\\w-])`, "g");
  return text.replace(pattern, (match) => tokens.get(match) ?? match);
}

const TICKET_STATUS: Record<
  number,
  { label: string; icon: typeof CircleIcon; className: string }
> = {
  0: { label: "Open", icon: CircleDashedIcon, className: "text-warning" },
  1: { label: "Assigned", icon: CircleIcon, className: "text-blue-500" },
  2: { label: "Resolved", icon: CheckIcon, className: "text-success" },
};

// Shared by sent and incoming messages so both animate in the same way.
const ARRIVE_FROM = { opacity: 0, y: 12, scale: 0.96 };
const ARRIVE_TO = { opacity: 1, y: 0, scale: 1 };
const ARRIVE_SPRING = { type: "spring", stiffness: 500, damping: 30 } as const;

// Removes one occurrence of `value`, leaving the rest of the list untouched.
function removeOne(list: string[], value: string) {
  const index = list.indexOf(value);
  return index === -1
    ? list
    : [...list.slice(0, index), ...list.slice(index + 1)];
}

// Marks where the replies that arrived while reading start.
const NewMessagesDivider = () => (
  <div className="flex items-center gap-3 text-xs font-medium text-accent">
    <span className="h-px flex-1 bg-accent" />
    New messages
    <span className="h-px flex-1 bg-accent" />
  </div>
);

// Quiet inline event (resolved / reopened) rendered between posts.
const TicketEvent = ({
  icon: Icon,
  tone,
  date,
  children,
}: {
  icon: typeof CheckIcon;
  tone: string;
  date: Date;
  children: React.ReactNode;
}) => (
  <div className="flex items-center gap-3 text-xs text-muted">
    <span className="h-px flex-1 bg-border" />
    <span className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-center">
      <Icon className={`size-3.5 shrink-0 ${tone}`} />
      {children}
      <time
        dateTime={date.toISOString()}
        title={date.toLocaleString()}
        className="opacity-70"
      >
        {timeAgo(date)}
      </time>
    </span>
    <span className="h-px flex-1 bg-border" />
  </div>
);

// Placeholder for a single post, mirroring Post: avatar beside a bubble with a
// meta line below it. `mine` posts are right-aligned with no avatar.
const PostSkeleton = ({ lines, mine = false }: { lines: number; mine?: boolean }) => {
  const column = (
    <div
      className={`flex flex-col gap-1 min-w-0 max-w-[80%] ${mine ? "items-end" : "items-start"}`}
    >
      <div className="flex flex-col gap-2 w-full py-3 px-4">
        {Array.from({ length: lines }).map((_, i) => (
          <Skeleton
            key={i}
            className={`h-4 rounded-md ${i === lines - 1 && lines > 1 ? "w-2/3" : "w-full"}`}
          />
        ))}
      </div>
      <Skeleton className="h-4 w-20 rounded-md" />
    </div>
  );

  if (mine) return <div className="flex w-full justify-end">{column}</div>;

  return (
    <div className="flex gap-3 items-start w-full">
      <Skeleton className="size-10 rounded-full shrink-0" />
      {column}
    </div>
  );
};

// Mirrors the real ticket layout (nav bar, header, posts, optional reply area)
// so the page doesn't shift when the ticket arrives or when switching tickets.
export function TicketSkeleton({ showReply }: { showReply: boolean }) {
  return (
    <>
      <div className="shrink-0 flex items-center justify-between gap-2 px-2 sm:px-4 py-2 border-b">
        <div className="flex items-center gap-2">
          <Skeleton className="size-8 rounded-md md:hidden" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
        <Skeleton className="h-4 w-20 rounded-md" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-20 rounded-md" />
          <Skeleton className="size-8 rounded-md" />
        </div>
      </div>
      <div className="shrink-0 flex flex-col gap-4 p-4 rounded-t-3xl">
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
          <Skeleton className="h-7 w-72 max-w-full rounded-md" />
          <div className="flex flex-wrap gap-2 items-center shrink-0">
            <Skeleton className="size-10 rounded-md" />
            <Skeleton className="size-10 rounded-md" />
            <Skeleton className="size-10 rounded-md" />
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
          <div className="flex gap-3 min-w-0">
            <div className="flex flex-row -space-x-2 shrink-0">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="size-8 rounded-full" />
            </div>
            <div className="flex flex-col gap-2 min-w-0">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-6 w-28 rounded-md" />
                <Skeleton className="h-6 w-20 rounded-md" />
              </div>
              <div className="flex gap-2 items-center flex-wrap">
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
        </div>
      </div>
      <div className="relative flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto">
        <div className="flex flex-col gap-4 p-4">
          <PostSkeleton lines={4} />
          <PostSkeleton lines={2} mine />
          <PostSkeleton lines={3} />
        </div>
      </div>
      {showReply && (
        <div className="shrink-0 p-4 border-t">
          <div className="flex flex-col gap-2 w-full">
            <div className="flex gap-3 items-center">
              <Skeleton className="h-10 w-full rounded-md" />
              <Skeleton className="h-10 w-20 rounded-md shrink-0" />
            </div>
            <Skeleton className="h-5 w-36 rounded-md" />
          </div>
        </div>
      )}
    </>
  );
}

export default function TicketUI({
  id,
  programId,
  isHelper,
  signedInUser,
  inotes,
  allowReply,
  slackAuthenticated,
  isAdmin,
  initialTicket,
}: {
  id: string;
  programId: string;
  isHelper: boolean;
  signedInUser?: SlackUser | null;
  inotes: INoteWithSlackUser[];
  allowReply: boolean;
  slackAuthenticated: boolean;
  isAdmin: boolean;
  initialTicket?: TicketWithReplies;
}) {
  const {
    data: ticket,
    error: ticketError,
    mutate,
  } = useSWR<TicketWithReplies>(`/api/ticket/${id}`, fetcher, {
    refreshInterval: REFRESH_INTERVAL,
    // only the server-rendered ticket may seed the cache; other tickets must
    // fetch so the skeleton shows while switching
    fallbackData: initialTicket?.id === id ? initialTicket : undefined,
    // the server already rendered this ticket, so skip the mount-time refetch
    revalidateOnMount: initialTicket?.id === id ? false : undefined,
  });

  const { data: inotesData, mutate: mutateINotes } = useSWR<
    INoteWithSlackUser[]
  >(isHelper ? `/api/ticket/${id}/inotes` : null, fetcher, {
    refreshInterval: REFRESH_INTERVAL,
    fallbackData: initialTicket?.id === id ? inotes : undefined,
    revalidateOnMount: initialTicket?.id === id ? false : undefined,
  });

  const { data: attachmentsData } = useSWR<{
    attachments: Record<string, SlackAttachment[]>;
  }>(`/api/ticket/${id}/attachments`, fetcher, {
    revalidateOnFocus: false,
  });
  const attachmentsByMessage = attachmentsData?.attachments ?? {};

  const [message, setMessage] = useState("");
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<MentionState | null>(null);
  const [mentionResults, setMentionResults] = useState<MentionOption[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionLoading, setMentionLoading] = useState(false);
  // Maps labels inserted from the mention menu ("@name") to Slack's syntax.
  const mentionTokens = useRef(new Map<string, string>());
  const [pendingMessages, setPendingMessages] = useState<PendingMessage[]>([]);
  // Chains sends so they reach the server one at a time, in the order they were sent.
  const sendQueue = useRef<Promise<void>>(Promise.resolve());
  const activeTicketId = useRef(id);
  const [internalNote, setInternalNote] = useState(false);
  const [linkingSlack, setLinkingSlack] = useState(false);
  const [reindexing, setReindexing] = useState(false);

  const { data: programInfo } = useSWR<ProgramWithAssignees>(
    `/api/programs/${programId}/info`,
    fetcher,
    {
      revalidateOnFocus: false,
    },
  );

  useEffect(() => {
    activeTicketId.current = id;
  }, [id]);

  // Previous/next navigation through the sidebar's list.
  const router = useRouter();
  const ticketList = useTicketList();
  const listItems = ticketList.items;
  const currentIndex = listItems.findIndex((item) => item.id === id);
  // a step waiting on the next page of the sidebar to load
  const pendingStep = useRef<1 | -1 | null>(null);

  function ticketHref(item: { id: string; programId: string }) {
    return `/dashboard/programs/${item.programId}/tickets/${item.id}`;
  }

  function stepTo(direction: 1 | -1) {
    if (currentIndex === -1) return;
    const target = listItems[currentIndex + direction];
    if (target) {
      pendingStep.current = null;
      router.push(ticketHref(target), { scroll: false });
      return;
    }
    if (direction === 1 && ticketList.hasMore) {
      pendingStep.current = 1;
      ticketList.loadMore();
    }
  }

  // Latest navigation state for handlers that outlive a render (keyboard, auto-advance).
  const navRef = useRef({ stepTo, autoAdvance: false });
  const [autoAdvance, setAutoAdvance] = useLocalStorageFlag(
    AUTO_ADVANCE_STORAGE_KEY,
    false,
  );
  useEffect(() => {
    navRef.current = { stepTo, autoAdvance };
  });

  // A ticket change cancels any step that was waiting on more pages.
  useEffect(() => {
    pendingStep.current = null;
  }, [id]);

  // Finishes a step that was waiting on the next page of the sidebar.
  useEffect(() => {
    const direction = pendingStep.current;
    if (direction === null) return;
    const index = listItems.findIndex((item) => item.id === id);
    if (index === -1) {
      pendingStep.current = null;
      return;
    }
    const target = listItems[index + direction];
    if (target) {
      pendingStep.current = null;
      router.push(ticketHref(target), { scroll: false });
    } else if (!ticketList.hasMore) {
      pendingStep.current = null;
    }
  }, [listItems, id, ticketList.hasMore, router]);

  // J = next, K = previous. Ignored while typing or with modifier keys.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "j" && key !== "k") return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='dialog']",
        )
      ) {
        return;
      }
      e.preventDefault();
      navRef.current.stepTo(key === "j" ? 1 : -1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Replies that arrived after this ticket was opened. They're computed while rendering so a
  // new reply mounts already animating in. `unseenReplyIds` drives the divider and jump button
  // until the user scrolls back down to the latest message.
  const [prevTicket, setPrevTicket] = useState(ticket);
  const [arrivedReplyIds, setArrivedReplyIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [unseenReplyIds, setUnseenReplyIds] = useState<Set<string>>(
    () => new Set(),
  );
  // Text of messages sent from this page that haven't come back as replies yet.
  const [sentReplyTexts, setSentReplyTexts] = useState<string[]>([]);
  const replyScrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(false);

  function isSentFromHere(r: TicketWithReplies["replies"][number]) {
    return (
      r.slackUserId === signedInUser?.id &&
      sentReplyTexts.includes(r.message.trim())
    );
  }

  if (ticket !== prevTicket) {
    setPrevTicket(ticket);
    if (ticket && prevTicket && prevTicket.id === ticket.id) {
      const known = new Set(prevTicket.replies.map((r) => r.id));
      const incoming = ticket.replies.filter((r) => !known.has(r.id));
      setArrivedReplyIds(
        new Set(incoming.filter((r) => !isSentFromHere(r)).map((r) => r.id)),
      );
      const echoes = incoming.filter(isSentFromHere);
      if (echoes.length > 0) {
        setSentReplyTexts(
          echoes.reduce(
            (texts, r) => removeOne(texts, r.message.trim()),
            sentReplyTexts,
          ),
        );
      }
    } else {
      setArrivedReplyIds(new Set());
      setUnseenReplyIds(new Set());
    }
  }

  useEffect(() => {
    if (arrivedReplyIds.size === 0) return;
    const el = replyScrollRef.current;
    if (el && (atBottomRef.current || el.scrollHeight <= el.clientHeight)) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      setUnseenReplyIds((prev) => new Set([...prev, ...arrivedReplyIds]));
    }
  }, [arrivedReplyIds]);

  function handleReplyScroll(el: HTMLDivElement) {
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
    atBottomRef.current = atBottom;
    if (atBottom) {
      setUnseenReplyIds((prev) => (prev.size === 0 ? prev : new Set()));
    }
  }

  function jumpToLatestReply() {
    const el = replyScrollRef.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  // Set when the user posts; the effect scrolls once the pending message is rendered.
  const scrollToLatestOnSend = useRef(false);
  useEffect(() => {
    if (!scrollToLatestOnSend.current) return;
    scrollToLatestOnSend.current = false;
    const el = replyScrollRef.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [pendingMessages]);

  // Applies `update` to the cached ticket immediately, then runs the action.
  // On failure the cache is restored; on success it revalidates from the server.
  function optimisticTicketUpdate<T>(
    action: Promise<T>,
    update: (current: TicketWithReplies) => TicketWithReplies,
  ) {
    return mutate(
      action.then(() => undefined),
      {
        optimisticData: (current) => update(current as TicketWithReplies),
        rollbackOnError: true,
        populateCache: false,
        revalidate: true,
      },
    );
  }

  async function handleConnectTag(id: string) {
    if (!ticket) return;
    const tag = ticket.program.tags.find((t) => t.id === id);
    try {
      await optimisticTicketUpdate(
        connectTag(id, ticket.id, ticket.program.id),
        (t) => ({
          ...t,
          tag: tag && !t.tag.some((x) => x.id === id) ? [...t.tag, tag] : t.tag,
        }),
      );
    } catch {
      toast("Cannot add this tag", {
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
  }
  async function handleDisconnectTag(id: string) {
    if (!ticket) return;
    try {
      await optimisticTicketUpdate(
        disconnectTag(id, ticket.id, ticket.program.id),
        (t) => ({ ...t, tag: t.tag.filter((x) => x.id !== id) }),
      );
    } catch {
      toast("Cannot remove this tag", {
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
  }

  const mentionTrigger = mention?.trigger;
  const mentionText = mention?.query.trim() ?? "";
  useEffect(() => {
    if (!mentionTrigger || mentionText.length < 2) return;
    let cancelled = false;
    setMentionLoading(true);
    const timeout = setTimeout(async () => {
      const results: MentionOption[] =
        mentionTrigger === "@"
          ? await searchSlackUsers(mentionText)
              .then((users) =>
                users
                  .filter((u) => u.name)
                  .map((u) => ({
                    kind: "user" as const,
                    id: u.id,
                    name: u.name,
                    detail: u.realName || u.displayName || undefined,
                  })),
              )
              .catch(() => [])
          : await searchSlackChannels(mentionText)
              .then((channels) =>
                channels
                  .filter((c) => c.name)
                  .map((c) => ({
                    kind: "channel" as const,
                    id: c.id,
                    name: c.name,
                  })),
              )
              .catch(() => []);
      if (!cancelled) {
        setMentionResults(results.slice(0, 8));
        setMentionIndex(0);
        setMentionLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [mentionTrigger, mentionText]);

  const showMentions = mention !== null && mentionText.length >= 2;
  const hasSuggestions =
    showMentions && !mentionLoading && mentionResults.length > 0;
  const activeMentionIndex = Math.min(
    mentionIndex,
    Math.max(mentionResults.length - 1, 0),
  );

  function handleMessageChange(value: string, caret: number) {
    setMessage(value);
    const match = MENTION_TRIGGER_RE.exec(value.slice(0, caret));
    setMention(
      match
        ? {
            trigger: match[2] as "@" | "#",
            query: match[3],
            start: caret - match[2].length - match[3].length,
            end: caret,
          }
        : null,
    );
  }

  function insertMention(option: MentionOption) {
    if (!mention) return;
    const label = `${mention.trigger}${option.name}`;
    const token =
      option.kind === "user"
        ? `<@${option.id}>`
        : `<#${option.id}>`;
    mentionTokens.current.set(label, token);
    setMessage(
      `${message.slice(0, mention.start)}${label} ${message.slice(mention.end)}`,
    );
    setMention(null);
    const caret = mention.start + label.length + 1;
    requestAnimationFrame(() => {
      messageRef.current?.focus();
      messageRef.current?.setSelectionRange(caret, caret);
    });
  }

  // Resolving is only offered for public replies, matching the Resolve button's permissions.
  const canPostAndResolve =
    !!ticket &&
    isAdmin &&
    ticket.program.allowResolver &&
    ticket.status !== 2 &&
    !internalNote;

  function handlePostMessage({ resolve = false }: { resolve?: boolean } = {}) {
    if (!ticket || message.length === 0) return;
    if (resolve && !canPostAndResolve) return;
    const text = expandMentions(message, mentionTokens.current);
    mentionTokens.current.clear();
    setMention(null);
    const pending: PendingMessage = {
      id: crypto.randomUUID(),
      ticketId: ticket.id,
      programId: ticket.programId,
      text,
      internal: internalNote,
      resolve,
      dateCreated: new Date(),
    };
    setPendingMessages((prev) => [...prev, pending]);
    scrollToLatestOnSend.current = true;
    setUnseenReplyIds((prev) => (prev.size === 0 ? prev : new Set()));
    if (!internalNote) {
      setSentReplyTexts((prev) => [...prev, pending.text.trim()]);
    }
    setMessage("");
    sendQueue.current = sendQueue.current.then(() =>
      sendPendingMessage(pending),
    );
  }

  async function sendPendingMessage(pending: PendingMessage) {
    try {
      if (pending.internal) {
        await postINote(pending.ticketId, pending.programId, pending.text);
        toast("This internal note has been posted.", {
          indicator: <CheckIcon />,
        });
        await mutateINotes();
      } else {
        await replyToTicket(pending.ticketId, pending.programId, pending.text);
        toast(
          "This message has been posted. It may take some time to update.",
          {
            indicator: <CheckIcon />,
          },
        );
        if (pending.resolve) {
          try {
            await resolveTicket(pending.ticketId);
            toast(
              "This ticket has been resolved. It may take some time to update.",
              {
                indicator: <CheckIcon />,
              },
            );
          } catch (e) {
            toast("The message was posted, but the ticket could not be resolved.", {
              indicator: <TriangleAlertIcon />,
              variant: "danger",
            });
            console.error(e);
          }
        }
      }
      await mutate();
      setPendingMessages((prev) => prev.filter((m) => m.id !== pending.id));
      // Auto-advance only after a public reply, and only if the user is still on that ticket.
      if (
        !pending.internal &&
        navRef.current.autoAdvance &&
        activeTicketId.current === pending.ticketId
      ) {
        navRef.current.stepTo(1);
      }
      return;
    } catch (e) {
      setPendingMessages((prev) => prev.filter((m) => m.id !== pending.id));
      if (!pending.internal) {
        setSentReplyTexts((prev) => removeOne(prev, pending.text.trim()));
      }
      // Give the text back so it isn't lost, unless the user has already typed something new.
      if (activeTicketId.current === pending.ticketId) {
        setMessage((prev) => (prev.length === 0 ? pending.text : prev));
      }
      const errMsg = e instanceof Error ? e.message : String(e);
      if (errMsg === "PARENT_MESSAGE_DELETED") {
        toast(
          "This ticket's original Slack message has been deleted, so replies can no longer be posted to this thread.",
          {
            indicator: <TriangleAlertIcon />,
            variant: "danger",
          },
        );
      } else if (
        errMsg === "SLACK_NOT_LINKED" ||
        errMsg === "SLACK_TOKEN_INVALID"
      ) {
        toast(
          "Your Slack account isn't linked or the link has expired. Please re-link your Slack account to reply.",
          {
            indicator: <TriangleAlertIcon />,
            variant: "danger",
          },
        );
      } else {
        toast("An error occured when posting", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      }
      console.error(e);
      return;
    }
  }

  async function handleLinkSlack() {
    setLinkingSlack(true);
    await authClient.oauth2.link({
      providerId: "slack",
      callbackURL: `/dashboard/programs/${programId}/tickets/${id}`,
    });
  }

  async function handleTicketDelete() {
    if (ticket) deleteTicket(ticket.id);
  }

  // Resolving can drop the ticket from the filtered list, so the next ticket
  // is captured before the action runs.
  function advanceAfterResolve(
    ticketId: string,
    next: { id: string; programId: string } | undefined,
  ) {
    if (!navRef.current.autoAdvance || !next) return;
    if (activeTicketId.current !== ticketId) return;
    router.push(ticketHref(next), { scroll: false });
  }

  async function handleResolve() {
    try {
      if (!ticket) return;
      const next =
        currentIndex === -1 ? undefined : listItems[currentIndex + 1];
      await resolveTicket(ticket.id);
      await mutate();
      advanceAfterResolve(ticket.id, next);
      toast("This ticket has been resolved. It may take some time to update.", {
        indicator: <CheckIcon />,
      });
      return;
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      if (errMsg === "PARENT_MESSAGE_DELETED") {
        toast(
          "This ticket's original Slack message has been deleted, so replies can no longer be posted to this thread.",
          {
            indicator: <TriangleAlertIcon />,
            variant: "danger",
          },
        );
      } else {
        toast("An error occured when resolving", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      }
      console.error(e);
      return;
    }
  }

  async function handleReopen() {
    try {
      if (!ticket) return;
      await optimisticTicketUpdate(reopenTicket(ticket.id), (t) => ({
        ...t,
        status: t.assignees.length > 0 ? 1 : 0,
      }));
      toast("Reopened the ticket. It may take some time to update.", {
        indicator: <CheckIcon />,
      });
      return;
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      if (errMsg === "PARENT_MESSAGE_DELETED") {
        toast(
          "This ticket's original Slack message has been deleted, so replies can no longer be posted to this thread.",
          {
            indicator: <TriangleAlertIcon />,
            variant: "danger",
          },
        );
      } else {
        toast("An error occured when reopening", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      }
      console.error(e);
      return;
    }
  }

  async function handleMacro(macroId: number) {
    try {
      if (!ticket) return;
      const next =
        currentIndex === -1 ? undefined : listItems[currentIndex + 1];
      await optimisticTicketUpdate(
        resolveTicketWithMacro(
          ticket.id,
          macroId,
          ticket.messageId,
          ticket.programId,
        ),
        (t) => ({ ...t, status: 2 }),
      );
      advanceAfterResolve(ticket.id, next);
      toast("Marked as resolved. It may take some time to update.", {
        indicator: <CheckIcon />,
      });
      return;
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      if (errMsg === "PARENT_MESSAGE_DELETED") {
        toast(
          "This ticket's original Slack message has been deleted, so replies can no longer be posted to this thread.",
          {
            indicator: <TriangleAlertIcon />,
            variant: "danger",
          },
        );
      } else {
        toast("An error occured when resolving", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      }
      console.error(e);
      return;
    }
  }

  async function handleReindex() {
    try {
      if (!ticket) return;
      setReindexing(true);
      await reindexTicket(ticket.id, ticket.programId);
      toast("Reindexed!", {
        indicator: <CheckIcon />,
      });
      mutate();
      setReindexing(false);
      return;
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      if (errMsg === "SCRAPER_OFFLINE") {
        toast("The scraper could not be reached. It may be offline.", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      } else if (errMsg === "THREAD_NOT_FOUND") {
        toast(
          "This ticket's Slack thread could not be found. It may have been deleted.",
          {
            indicator: <TriangleAlertIcon />,
            variant: "danger",
          },
        );
      } else if (errMsg === "THREAD_IS_PINNED") {
        toast("This ticket's message is pinned, so it cannot be reindexed.", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      } else {
        toast("An error occured when reindexing", {
          indicator: <TriangleAlertIcon />,
          variant: "danger",
        });
      }
      console.error(e);
      setReindexing(false);
      return;
    }
  }

  async function handleAssign(helperId: string) {
    if (!ticket) return;
    const helper = (programInfo?.assignedUsers ?? []).find(
      (u) => u.id === helperId,
    );
    try {
      await optimisticTicketUpdate(
        assignTicketToHelper(ticket.id, ticket.programId, helperId),
        (t) => ({
          ...t,
          assignees:
            helper && !t.assignees.some((a) => a.id === helperId)
              ? [...t.assignees, helper]
              : t.assignees,
          status: t.status === 0 ? 1 : t.status,
        }),
      );
      return;
    } catch {
      toast("Cannot assign this ticket", {
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
  }

  async function handleUnassign(userId: string) {
    if (!ticket) return;
    try {
      await optimisticTicketUpdate(
        unassignTicketUser(ticket.id, ticket.programId, userId),
        (t) => {
          const assignees = t.assignees.filter((a) => a.id !== userId);
          return {
            ...t,
            assignees,
            status: assignees.length === 0 ? 0 : t.status,
          };
        },
      );
      return;
    } catch {
      toast("Cannot unassign this helper", {
        indicator: <TriangleAlertIcon />,
        variant: "danger",
      });
      return;
    }
  }

  const timeline = ticket
    ? [
        ...ticket.replies.map((r) => ({
          kind: "reply" as const,
          date: new Date(r.dateCreated).getTime(),
          r,
        })),
        ...(isHelper ? (inotesData ?? []) : []).map((n) => ({
          kind: "note" as const,
          date: new Date(n.dateCreated).getTime(),
          n,
        })),
      ].sort((a, b) => a.date - b.date)
    : [];
  const unseenCount = ticket
    ? ticket.replies.filter((r) => unseenReplyIds.has(r.id)).length
    : 0;
  const firstUnseen = timeline.find(
    (entry) => entry.kind === "reply" && unseenReplyIds.has(entry.r.id),
  );
  const firstUnseenId =
    firstUnseen?.kind === "reply" ? firstUnseen.r.id : undefined;

  let status = TICKET_STATUS[0];
  if (ticket) {
    status = TICKET_STATUS[ticket.status];
  }
  const StatusIcon = status.icon;

  return (
    <Card className="m-2 p-0 gap-0 overflow-hidden h-full min-h-0 flex flex-col">
      {!ticket && !ticketError && (
        <TicketSkeleton showReply={isHelper && !!signedInUser && allowReply} />
      )}
      {ticketError && (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>There was a problem fetching this ticket</Alert.Title>
            <Alert.Description>
              Please try again by refreshing.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
      {ticket && (
        <>
          <TicketNavigationBar
            position={currentIndex === -1 ? null : currentIndex + 1}
            total={ticketList.total}
            canPrev={currentIndex > 0}
            canNext={
              currentIndex !== -1 &&
              (currentIndex < listItems.length - 1 || ticketList.hasMore)
            }
            onPrev={() => stepTo(-1)}
            onNext={() => stepTo(1)}
            autoAdvance={autoAdvance}
            onAutoAdvanceChange={setAutoAdvance}
            backHref={`/dashboard/programs/${programId}/tickets`}
          />
          <div className="shrink-0 flex flex-col gap-4 p-4 rounded-t-3xl">
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
              <h2 className="min-w-0 break-words text-xl">
                {getShortTitle(ticket.message).length > 0 ? (
                  getShortTitle(ticket.message)
                ) : (
                  <span className="text-muted italic">[No title provided]</span>
                )}
              </h2>
              <div className="flex flex-wrap gap-2 items-center shrink-0">
                <Link
                  href={`https://hackclub.slack.com/archives/${ticket.program.channelId}/p${Number(ticket.messageId) * 1000000}`}
                  target="_blank"
                >
                  <Button variant="ghost" isIconOnly>
                    <FaSlack width={16} />
                  </Button>
                </Link>
                {isHelper && ticket.program.managed && ticket.status !== 2 && (
                  <Dropdown>
                    <Button
                      isIconOnly
                      variant="ghost"
                      aria-label="Assign helper"
                    >
                      <UserPlusIcon />
                    </Button>
                    <Dropdown.Popover>
                      <Dropdown.Menu>
                        {(programInfo?.assignedUsers ?? []).filter(
                          (u) => !ticket.assignees.some((a) => a.id === u.id),
                        ).length === 0 && (
                          <Dropdown.Item isDisabled key="none">
                            No other helpers
                          </Dropdown.Item>
                        )}
                        {(programInfo?.assignedUsers ?? [])
                          .filter(
                            (u) => !ticket.assignees.some((a) => a.id === u.id),
                          )
                          .map((u) => (
                            <Dropdown.Item
                              key={u.id}
                              onClick={() => handleAssign(u.id)}
                            >
                              {u.username}
                            </Dropdown.Item>
                          ))}
                      </Dropdown.Menu>
                    </Dropdown.Popover>
                  </Dropdown>
                )}
                {isHelper && (
                  <Dropdown>
                    <Button variant="ghost" isIconOnly>
                      <TagIcon width={12} />
                    </Button>
                    <Dropdown.Popover>
                      <Dropdown.Menu>
                        {ticket.program.tags.map((t) => (
                          <Dropdown.Item
                            onClick={() => handleConnectTag(t.id)}
                            key={t.id}
                          >
                            {t.name}
                          </Dropdown.Item>
                        ))}
                      </Dropdown.Menu>
                    </Dropdown.Popover>
                  </Dropdown>
                )}
                {isAdmin && (
                  <>
                    <Button
                      onClick={handleTicketDelete}
                      variant="ghost"
                      isIconOnly
                    >
                      <TrashIcon />
                    </Button>
                    <Button
                      onClick={handleReindex}
                      isPending={reindexing}
                      variant="ghost"
                      isIconOnly
                    >
                      {reindexing ? (
                        <>
                          <Spinner color="current" />
                        </>
                      ) : (
                        <>
                          <RefreshCwIcon />
                        </>
                      )}
                    </Button>
                    {ticket.program.allowResolver && ticket.status !== 2 && (
                      <ButtonGroup>
                        <Button onClick={handleResolve} variant="primary">
                          <CheckIcon />
                          Resolve
                        </Button>
                        {ticket.program.managed && (
                          <Dropdown>
                            <Button
                              isIconOnly
                              variant="primary"
                              aria-label="Resolve with macro"
                            >
                              <ChevronDownIcon />
                            </Button>
                            <Dropdown.Popover>
                              <Dropdown.Menu>
                                {MANAGED_PROGRAM_MACROS.filter(
                                  (m) =>
                                    m.action === "resolve" &&
                                    m.macro !== "?resolve",
                                ).map((m, i) => (
                                  <Dropdown.Item
                                    key={m.macro}
                                    onClick={() => handleMacro(i)}
                                  >
                                    {m.label}
                                  </Dropdown.Item>
                                ))}
                              </Dropdown.Menu>
                            </Dropdown.Popover>
                          </Dropdown>
                        )}
                      </ButtonGroup>
                    )}
                    {ticket.program.allowResolver && ticket.status === 2 && (
                      <Button onClick={handleReopen} variant="secondary">
                        <CircleIcon />
                        Reopen
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
              <div className="flex gap-3 min-w-0">
                <div className="flex flex-row -space-x-2">
                  <Tooltip delay={0}>
                    <Tooltip.Trigger>
                      <div className="relative inline-block">
                        <Link
                          href={`/dashboard/profile/${ticket.slackUser.id}/program/${ticket.programId}`}
                          target="_blank"
                        >
                          <Avatar size="sm">
                            <Avatar.Image
                              src={`https://cachet.dunkirk.sh/users/${ticket.slackUser.id}/r`}
                              alt="Profile picture"
                            />
                            <Avatar.Fallback>
                              {ticket.slackUser.username.substring(0, 1)}
                            </Avatar.Fallback>
                          </Avatar>
                        </Link>
                      </div>
                    </Tooltip.Trigger>
                    <Tooltip.Content>
                      {ticket.slackUser.username}
                    </Tooltip.Content>
                  </Tooltip>
                  {ticket.assignees.map((user) => (
                    <Tooltip delay={0} key={user.id}>
                      <Tooltip.Trigger>
                        <div className="relative inline-block">
                          <Link
                            href={`/dashboard/profile/${user.id}/program/${ticket.programId}`}
                            target="_blank"
                          >
                            <Avatar size="sm">
                              <Avatar.Image
                                src={`https://cachet.dunkirk.sh/users/${user.id}/r`}
                                alt="Profile picture"
                              />
                              <Avatar.Fallback>
                                {user.username.substring(0, 1)}
                              </Avatar.Fallback>
                            </Avatar>
                          </Link>
                          {isHelper &&
                            ticket.program.managed &&
                            ticket.status !== 2 && (
                              <button
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleUnassign(user.id);
                                }}
                                className="absolute -top-1 -right-1 flex items-center justify-center w-4 h-4 bg-danger text-danger-foreground rounded-full hover:opacity-80 disabled:opacity-50"
                              >
                                <XIcon width={10} />
                              </button>
                            )}
                        </div>
                      </Tooltip.Trigger>
                      <Tooltip.Content>
                        <p>{user.username}</p>
                      </Tooltip.Content>
                    </Tooltip>
                  ))}
                </div>

                <div className="flex flex-col gap-2 min-w-0">
                  <div className="flex flex-col gap-2 flex-wrap">
                    <Link
                      href={`/dashboard/profile/${ticket.slackUser.id}/program/${ticket.programId}`}
                    >
                      <p className="font-medium">{ticket.slackUser.username}</p>
                    </Link>
                    <div
                      className={`flex items-center gap-2 font-medium ${status.className}`}
                    >
                      <StatusIcon className="size-4 shrink-0" />
                      {status.label}
                    </div>
                  </div>

                  <div className="flex gap-2 items-center flex-wrap">
                    {ticket.tag.map((t) => (
                      <Chip key={t.id}>
                        {t.name}{" "}
                        <button
                          onClick={() => handleDisconnectTag(t.id)}
                          className="hover:cursor-pointer"
                        >
                          <XIcon width={12} />
                        </button>
                      </Chip>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-end gap-1 shrink-0 text-muted">
                <time
                  dateTime={new Date(ticket.dateCreated).toISOString()}
                  title={new Date(ticket.dateCreated).toLocaleString()}
                  className="text-foreground"
                >
                  {timeAgo(new Date(ticket.dateCreated))}
                </time>
              </div>
            </div>
          </div>
          <div
            ref={replyScrollRef}
            onScroll={(e) => handleReplyScroll(e.currentTarget)}
            className="relative flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto"
          >
            <div className="flex flex-col gap-4 p-4 ">
              <Post
                username={ticket.slackUser.username}
                message={ticket.message}
                slackId={ticket.slackUserId}
                dateCreated={ticket.dateCreated}
                programId={ticket.programId}
                op
                attachments={attachmentsByMessage[ticket.messageId]}
              />
              {timeline.map((entry) => {
                if (entry.kind === "note") {
                  const n = entry.n;
                  return (
                    <Post
                      key={`note-${n.id}`}
                      username={n.actor.username}
                      message={n.message}
                      slackId={n.actor.id}
                      internal
                      mine={signedInUser?.id === n.actor.id}
                      dateCreated={n.dateCreated}
                      programId={ticket.programId}
                    />
                  );
                }
                const r = entry.r;
                const m = RESOLVE_MACROS.findLast((m) =>
                  r.message.includes(m.keyword),
                );
                if (m && r.slackUser.isBot) {
                  return (
                    <TicketEvent
                      key={r.id}
                      icon={CheckIcon}
                      tone="text-success"
                      date={new Date(r.dateCreated)}
                    >
                      {m.friendlyMessage}
                    </TicketEvent>
                  );
                }
                if (
                  r.slackUser.isBot ||
                  process.env["NEXT_PUBLIC_RESOLVER_USER_ID"] === r.slackUser.id
                ) {
                  if (
                    (r.message.includes(ticket.program.resolveKeyword) &&
                      process.env["NEXT_PUBLIC_RESOLVER_USER_ID"] !==
                        r.resolver?.id) ||
                    (process.env["NEXT_PUBLIC_RESOLVER_USER_ID"] ===
                      r.slackUser.id &&
                      r.message.includes("Marked as resolved"))
                  ) {
                    const resolver = r.resolver;
                    return (
                      <TicketEvent
                        key={r.id}
                        icon={CheckIcon}
                        tone="text-success"
                        date={new Date(r.dateCreated)}
                      >
                        Resolved by
                        <span className="font-medium text-foreground">
                          {resolver ? resolver.username : "a non-indexed user"}
                        </span>
                        {resolver && resolver.id === ticket.slackUserId && (
                          <span className="text-accent">· OP</span>
                        )}
                        {resolver &&
                          resolver.programs.some((p) => p.id === programId) && (
                            <span className="text-success">· Helper</span>
                          )}
                      </TicketEvent>
                    );
                  }
                  if (
                    r.message.includes("reopened") &&
                    r.reopener &&
                    r.reopener.id !==
                      process.env["NEXT_PUBLIC_RESOLVER_USER_ID"]
                  ) {
                    const reopener = r.reopener;
                    return (
                      <TicketEvent
                        key={r.id}
                        icon={CircleAlertIcon}
                        tone="text-warning"
                        date={new Date(r.dateCreated)}
                      >
                        Reopened by
                        <span className="font-medium text-foreground">
                          {reopener ? reopener.username : "a non-indexed user"}
                        </span>
                        {reopener && reopener.id === ticket.slackUserId && (
                          <span className="text-accent">· OP</span>
                        )}
                        {reopener &&
                          reopener.programs.some((p) => p.id === programId) && (
                            <span className="text-success">· Helper</span>
                          )}
                      </TicketEvent>
                    );
                  }
                  if (
                    r.message.includes("someone") ||
                    r.message.includes("received")
                  ) {
                    return;
                  }
                }
                return (
                  <Fragment key={r.id}>
                    {r.id === firstUnseenId && <NewMessagesDivider />}
                    <motion.div
                      initial={arrivedReplyIds.has(r.id) ? ARRIVE_FROM : false}
                      animate={ARRIVE_TO}
                      transition={ARRIVE_SPRING}
                    >
                      <Post
                        username={r.slackUser.username}
                        message={r.message}
                        slackId={r.slackUserId}
                        op={ticket.slackUserId === r.slackUserId}
                        mine={signedInUser?.id === r.slackUserId}
                        isHelper={r.slackUser.programs.some(
                          (p) => p.id === programId,
                        )}
                        dateCreated={r.dateCreated}
                        programId={ticket.programId}
                        attachments={
                          r.messageId
                            ? attachmentsByMessage[r.messageId]
                            : undefined
                        }
                      />
                    </motion.div>
                  </Fragment>
                );
              })}
              {pendingMessages
                .filter((p) => p.ticketId === id)
                .map((p) => (
                  <motion.div
                    key={p.id}
                    initial={ARRIVE_FROM}
                    animate={ARRIVE_TO}
                    transition={ARRIVE_SPRING}
                  >
                    <Post
                      username={signedInUser?.username ?? ""}
                      message={p.text}
                      slackId={signedInUser?.id ?? ""}
                      internal={p.internal}
                      mine
                      dateCreated={p.dateCreated}
                      programId={p.programId}
                      pending
                    />
                  </motion.div>
                ))}
              {unseenCount > 0 && (
                <div className="sticky bottom-4 flex justify-center">
                  <Button
                    size="sm"
                    className="shadow-md"
                    onClick={jumpToLatestReply}
                  >
                    <ArrowDownIcon />
                    {unseenCount} new{" "}
                    {unseenCount === 1 ? "message" : "messages"}
                  </Button>
                </div>
              )}
            </div>
          </div>
          {isHelper && signedInUser && allowReply && (
            <div className="shrink-0 p-4 border-t">
              {slackAuthenticated ? (
                <div className="flex flex-col gap-2 w-full">
                  <div className="flex gap-3 items-center">
                    <div className="relative min-w-0 w-full">
                      {showMentions && (
                        <div
                          role="listbox"
                          aria-label="Mention suggestions"
                          className="absolute bottom-full left-0 right-0 z-20 mb-2 flex max-h-72 flex-col gap-0.5 overflow-y-auto rounded-2xl border bg-surface p-1.5 shadow-surface"
                        >
                          {mentionLoading && (
                            <div className="px-2.5 py-2 text-sm text-muted">
                              Searching...
                            </div>
                          )}
                          {!mentionLoading && mentionResults.length === 0 && (
                            <div className="px-2.5 py-2 text-sm text-muted">
                              No results
                            </div>
                          )}
                          {!mentionLoading && mentionResults.map((option, i) => (
                            <button
                              key={`${option.kind}-${option.id}`}
                              type="button"
                              role="option"
                              aria-selected={i === activeMentionIndex}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                insertMention(option);
                              }}
                              onMouseEnter={() => setMentionIndex(i)}
                              className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                                i === activeMentionIndex ? "bg-default" : ""
                              }`}
                            >
                              {option.kind === "user" ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={`https://cachet.dunkirk.sh/users/${option.id}/r`}
                                  alt=""
                                  className="size-7 shrink-0 rounded-full object-cover"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                />
                              ) : (
                                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-soft-foreground">
                                  <HashIcon className="size-3.5" />
                                </span>
                              )}
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate text-sm font-medium">
                                  {option.kind === "user" ? "@" : "#"}
                                  {option.name}
                                </span>
                                {option.detail && (
                                  <span className="truncate text-xs text-muted">
                                    {option.detail}
                                  </span>
                                )}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      <TextArea
                        ref={messageRef}
                        className="w-full"
                        rows={1}
                        placeholder={
                          internalNote ? "Add an internal note..." : "Reply..."
                        }
                        onChange={(e) =>
                          handleMessageChange(
                            e.target.value,
                            e.target.selectionStart ?? e.target.value.length,
                          )
                        }
                        onBlur={() => setMention(null)}
                        value={message}
                        onKeyDown={(e) => {
                          if (showMentions) {
                            if (
                              hasSuggestions &&
                              (e.key === "ArrowDown" || e.key === "ArrowUp")
                            ) {
                              e.preventDefault();
                              const step = e.key === "ArrowDown" ? 1 : -1;
                              setMentionIndex(
                                (activeMentionIndex +
                                  step +
                                  mentionResults.length) %
                                  mentionResults.length,
                              );
                              return;
                            }
                            if (
                              hasSuggestions &&
                              (e.key === "Enter" || e.key === "Tab")
                            ) {
                              e.preventDefault();
                              insertMention(mentionResults[activeMentionIndex]);
                              return;
                            }
                            if (e.key === "Escape") {
                              e.preventDefault();
                              setMention(null);
                              return;
                            }
                          }
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            if (message.length > 0) {
                              handlePostMessage({
                                resolve: (e.metaKey || e.ctrlKey) && canPostAndResolve,
                              });
                            }
                          }
                        }}
                        variant="secondary"
                      />
                    </div>
                    <Button
                      onClick={() => handlePostMessage()}
                      isDisabled={message.length === 0}
                    >
                      {internalNote ? (
                        <>
                          <PlusIcon />
                          Add note
                        </>
                      ) : (
                        <>
                          <SendIcon />
                          Send
                        </>
                      )}
                    </Button>
                    {canPostAndResolve && (
                      <Tooltip delay={0}>
                        <Tooltip.Trigger>
                          <Button
                            variant="secondary"
                            onClick={() => handlePostMessage({ resolve: true })}
                            isDisabled={message.length === 0}
                            aria-keyshortcuts="Control+Enter Meta+Enter"
                          >
                            <CheckIcon />
                            Send & resolve
                          </Button>
                        </Tooltip.Trigger>
                        <Tooltip.Content>
                          Send and resolve (⌘/Ctrl + Enter)
                        </Tooltip.Content>
                      </Tooltip>
                    )}
                  </div>
                  <Checkbox
                    isSelected={internalNote}
                    onChange={setInternalNote}
                    variant="secondary"
                  >
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      Internal note
                    </Checkbox.Content>
                  </Checkbox>
                </div>
              ) : (
                <Alert status="warning">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>
                      To reply, link your Slack account.
                    </Alert.Title>
                    <Alert.Description>
                      <Button
                        onClick={handleLinkSlack}
                        isPending={linkingSlack}
                      >
                        {linkingSlack ? (
                          <>
                            <Spinner color="current" /> Linking...
                          </>
                        ) : (
                          "Sign in with Slack"
                        )}
                      </Button>
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}  
            </div>
          )}
        </>
      )}
    </Card>
  );
}

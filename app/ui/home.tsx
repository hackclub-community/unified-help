"use client";
import { GlobalStats, ProgramWithCount } from "../lib/types";
import {
  Avatar,
  Button,
  ButtonGroup,
  Card,
  Checkbox,
  Chip,
  Input,
  SearchField,
  Tabs,
  TextArea,
  ToggleButton,
} from "@heroui/react";
import {
  CheckIcon,
  CircleDashedIcon,
  CircleIcon,
  ChevronDownIcon,
  FilterIcon,
  MousePointer2Icon,
  PencilLineIcon,
  ReplyIcon,
  RocketIcon,
  SearchIcon,
  SendIcon,
  SparklesIcon,
  InboxIcon,
  LayoutDashboardIcon,
  PodiumIcon,
  SettingsIcon,
  TagIcon,
  UserPlusIcon,
  UserRoundIcon,
  UserRoundXIcon,
  UsersRoundIcon,
} from "lucide-react";
import { FaSlack } from "react-icons/fa";
import Image from "next/image";
import SignInButton from "@/app/ui/sign-in-button";
import Marquee from "react-fast-marquee";
import { useEffect, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import Link from "next/link";
import { authClient } from "../lib/auth-client";
export default function HomeUI({
  stats,
  programs,
}: {
  stats: GlobalStats;
  programs: ProgramWithCount[];
}) {
  const { data: session } = authClient.useSession();

  return (
    <div className="flex flex-col gap-2 w-full flex-1 min-h-0 overflow-y-auto">
      <div className="grow bg-radial-[at_25%_25%] dark:from-[#133856] light:from-[#338eda] to-transparent to-75%">
        <div className="flex flex-col w-full justify-between items-center gap-12 bg-radial-[at_75%_25%] dark:from-[#3e0e15] light:from-[#ec3750] to-transparent to-75% p-6 md:p-12">
          <div className="flex flex-col gap-8 md:gap-12 w-full md:w-1/2 text-center justify-center items-center">
            <p className="text-4xl md:text-6xl">
              All your{" "}
              <span className="text-[#ec3750] font-bold">Hack Club</span>{" "}
              support programs. <b>One place.</b>
            </p>
            <p className="text-xl md:text-3xl text-muted">
              Deploy full support bots, handle all your support tickets, and
              work together on Hack Club&apos;s official platform for support.
            </p>

            <div className="flex flex-wrap justify-center gap-2 items-center">
              {session ? (
                <Link href="/dashboard">
                  <Button size="lg">
                    <RocketIcon />
                    Launch
                  </Button>
                </Link>
              ) : (
                <SignInButton>
                  <RocketIcon />
                  Sign in with Hack Club
                </SignInButton>
              )}
              <Link href="/dashboard/add-program" target="_blank">
                <Button variant="secondary" size="lg">
                  <PencilLineIcon />
                  Get Unified Help for your program
                </Button>
              </Link>
              <Link
                href="https://github.com/normalperson543/unified-help"
                target="_blank"
              >
                <Button variant="secondary" size="lg">
                  <Image
                    src="/assets/github.svg"
                    width={16}
                    height={16}
                    alt="GitHub logo"
                  />
                  Contribute on GitHub
                </Button>
              </Link>
            </div>
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3">
                <h2 className="text-xl font-bold text-muted uppercase tracking-widest">
                  Trusted by your favorite programs
                </h2>
                <p className="text-muted">
                  Unified Help is not affiliated or endorsed with any of these
                  programs.
                </p>
              </div>
              <Marquee pauseOnHover>
                <div className="flex flex-row gap-8">
                  {programs.map((p) =>
                    p.logo ? (
                      <Image
                        key={p.id}
                        src={p.logo}
                        alt="Program logo"
                        width={32}
                        height={32}
                        className="grayscale"
                      />
                    ) : (
                      <p key={p.id} className="text-muted">
                        {p.name}
                      </p>
                    ),
                  )}
                </div>
              </Marquee>
            </div>
          </div>
          <HeroProductPreview />
        </div>
      </div>
      <div className="flex flex-row px-6 md:px-32">
        <div className="flex flex-col">
          <h2 className="text-2xl md:text-3xl font-bold">
            Less time on support. More time on making cool stuff.
          </h2>
          <p>
            Support is tedious. Digging through endless amounts of jumbled
            tickets, all with various statuses, takes a lot of time. Time you
            could&apos;ve spent maintaining your program.
          </p>
          <p>
            Unified Help puts your tickets front and center, providing a web
            frontend for your support channel. It allows your support team to
            filter and sort through tickets, manage their own support workload,
            and reply to tickets.
          </p>
        </div>
      </div>
    </div>
  );
}

function HeroProductPreview() {
  const [phase, setPhase] = useState<
    "idle" | "posting" | "received" | "resolved" | "clearing"
  >("idle");

  useEffect(() => {
    const nextPhase = {
      idle: "posting",
      posting: "received",
      received: "resolved",
      resolved: "clearing",
      clearing: "idle",
    }[phase] as typeof phase;
    const delay =
      phase === "idle"
        ? 1800
        : phase === "posting"
          ? 1800
          : phase === "clearing"
            ? 700
            : 2600;
    const timer = window.setTimeout(() => setPhase(nextPhase), delay);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const isResolved = phase === "resolved" || phase === "clearing";
  const isAssigned = phase === "posting" || phase === "received" || isResolved;
  const activeStatus = isResolved
    ? "resolved"
    : isAssigned
      ? "assigned"
      : "open";
  const status = isResolved
    ? { label: "Resolved", icon: CheckIcon, className: "text-success" }
    : isAssigned
      ? { label: "Assigned", icon: CircleIcon, className: "text-blue-500" }
      : { label: "Open", icon: CircleDashedIcon, className: "text-warning" };
  const StatusIcon = status.icon;

  return (
    <div className="relative w-full max-w-5xl xl:w-4/5 xl:max-w-none py-8 sm:py-12">
      <Card className="relative overflow-visible p-0 shadow-2xl">
        <div className="flex min-h-150 w-full text-[10px] sm:text-xs">
          <HeroMainSidebar />
          <HeroTicketSidebar activeStatus={activeStatus} />

          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="shrink-0 flex flex-col gap-3 p-3 sm:p-4">
              <div className="flex flex-wrap justify-between gap-2">
                <h3 className="min-w-0 truncate text-sm font-semibold sm:text-base">
                  How do I make a Hack Club?
                </h3>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label="Open in Slack"
                    className="max-sm:hidden"
                  >
                    <FaSlack />
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label="Assign helper"
                    className="max-sm:hidden"
                  >
                    <UserPlusIcon />
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label="Add tag"
                    className="max-sm:hidden"
                  >
                    <TagIcon />
                  </Button>
                  {isResolved ? (
                    <Button size="sm" variant="secondary">
                      <CircleIcon width={12} />
                      Reopen
                    </Button>
                  ) : (
                    <ButtonGroup>
                      <Button size="sm" variant="primary">
                        <CheckIcon width={12} />
                        Resolve
                      </Button>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="primary"
                        aria-label="Resolve with macro"
                      >
                        <ChevronDownIcon width={12} />
                      </Button>
                    </ButtonGroup>
                  )}
                </div>
              </div>
              <div className="flex justify-between gap-4">
                <div className="flex min-w-0 gap-3">
                  <div className="flex -space-x-2">
                    <Avatar size="sm">
                      <Avatar.Fallback>D</Avatar.Fallback>
                    </Avatar>
                    {isAssigned && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                      >
                        <Avatar size="sm">
                          <Avatar.Fallback>N</Avatar.Fallback>
                        </Avatar>
                      </motion.div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col gap-2">
                    <p className="font-medium">Devarsh</p>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={status.label}
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        transition={{ duration: 0.2 }}
                        className={`flex items-center gap-2 font-medium ${status.className}`}
                      >
                        <StatusIcon className="size-3.5 shrink-0" />
                        {status.label}
                      </motion.div>
                    </AnimatePresence>
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip>clubs</Chip>
                      <Chip>urgent</Chip>
                    </div>
                  </div>
                </div>
                <p className="shrink-0 text-muted">Opened today</p>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-3 sm:p-4">
              <HeroPost
                username="Devarsh"
                label="OP"
                message="How do I make a Hack Club?"
              />
              <AnimatePresence initial={false} mode="popLayout">
                {(phase === "posting" ||
                  phase === "received" ||
                  phase === "resolved") && (
                  <motion.div
                    key="helper-reply"
                    initial={{ opacity: 0, y: 18, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -18, height: 0 }}
                    layout
                    transition={{ type: "spring", stiffness: 260, damping: 22 }}
                  >
                    <HeroPost
                      username="normalperson543"
                      label="Helper"
                      message="check out apply.hackclub.com!"
                      helper
                    />
                  </motion.div>
                )}
                {(phase === "received" || phase === "resolved") && (
                  <motion.div
                    key="op-reply"
                    initial={{ opacity: 0, y: 18, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -18, height: 0 }}
                    layout
                    transition={{ type: "spring", stiffness: 260, damping: 22 }}
                  >
                    <HeroPost
                      username="Devarsh"
                      label="OP"
                      message="Thanks, found it!"
                    />
                  </motion.div>
                )}
                {phase === "resolved" && (
                  <motion.div
                    key="resolution-event"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96, height: 0 }}
                    layout
                    className="flex items-center gap-1 rounded-md border border-green-200 bg-green-50 p-2 text-green-950 dark:border-green-700 dark:bg-green-950 dark:text-green-50"
                  >
                    <CheckIcon width={14} /> Marked as <b>resolved</b> by
                    normalperson543
                    <Chip variant="primary" color="success">
                      Helper
                    </Chip>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="shrink-0 border-t border-accent-background p-3 sm:p-4">
              <motion.div
                className="flex flex-col gap-2"
                animate={{ opacity: isResolved ? 0.55 : 1 }}
                transition={{ duration: 0.4 }}
              >
                <div className="flex items-center gap-3">
                  <TextArea
                    aria-label="Reply"
                    className="w-full"
                    rows={1}
                    disabled={isResolved}
                    value={
                      phase === "idle" ? "check out apply.hackclub.com!" : ""
                    }
                    placeholder={isResolved ? "Ticket resolved" : "Reply..."}
                    variant="secondary"
                    readOnly
                  />
                  <Button
                    size="sm"
                    className="shrink-0"
                    isPending={phase === "posting"}
                    isDisabled={isResolved}
                  >
                    {phase === "posting" ? (
                      "Sending..."
                    ) : (
                      <>
                        <SendIcon /> Send
                      </>
                    )}
                  </Button>
                </div>
                <Checkbox isSelected={false} variant="secondary">
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    Internal note
                  </Checkbox.Content>
                </Checkbox>
              </motion.div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function HeroMainSidebar() {
  const navItems = [
    { label: "Dashboard", icon: LayoutDashboardIcon },
    { label: "Inbox", icon: InboxIcon, count: 24, active: true },
    { label: "People", icon: UsersRoundIcon, count: 6 },
    { label: "Leaderboard", icon: PodiumIcon },
    { label: "Settings", icon: SettingsIcon },
  ];

  return (
    <div className="hidden w-36 shrink-0 flex-col justify-between gap-2 border-r border-accent-background bg-background p-2 sm:flex sm:w-48 sm:p-3">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <Button isIconOnly size="sm" variant="secondary" aria-label="Home">
            <Image src="/assets/logo.svg" width={12} height={12} alt="" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="min-w-0 flex-1 justify-between"
          >
            <span className="truncate">All programs</span>
            <ChevronDownIcon width={12} />
          </Button>
        </div>
        <div className="flex w-full min-w-0 items-center gap-1">
          <SearchIcon width={12} className="shrink-0" />
          <Input
            aria-label="Search"
            placeholder="Search"
            className="min-w-0 flex-1"
          />
        </div>
        <nav className="flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Button
                key={item.label}
                fullWidth
                size="sm"
                variant={item.active ? "primary" : "ghost"}
                className={`justify-start px-3 font-medium ${item.active ? "rounded-lg" : "rounded-3xl text-muted"}`}
              >
                <Icon width={12} />
                <span className="flex-1 text-left">{item.label}</span>
                {item.count !== undefined && (
                  <span className="font-bold">{item.count}</span>
                )}
              </Button>
            );
          })}
        </nav>
      </div>
      <Button
        fullWidth
        variant="ghost"
        className="h-12 justify-start rounded-3xl px-2"
      >
        <Avatar size="sm" className="size-5">
          <Avatar.Fallback>N</Avatar.Fallback>
        </Avatar>
        <div className="flex flex-col gap-0.5 text-left font-medium">
          <p>normalperson543</p>
          <p className="text-muted">HQ account</p>
        </div>
      </Button>
    </div>
  );
}

function HeroTicketSidebar({
  activeStatus,
}: {
  activeStatus: "open" | "assigned" | "resolved";
}) {
  return (
    <div className="flex w-[40%] shrink-0 flex-col gap-2 border-r border-accent-background bg-background p-2 sm:w-[30%] sm:p-3">
      <div className="flex flex-col gap-2">
        <Tabs defaultSelectedKey="all" className="w-full">
          <Tabs.ListContainer>
            <Tabs.List aria-label="Ticket views">
              <Tabs.Tab id="mine" className="gap-2.5 px-3">
                <UserRoundIcon size={12} />
                <span className="font-bold text-muted tabular-nums">12</span>
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="unassigned" className="gap-2.5 px-3">
                <UserRoundXIcon size={12} />
                <span className="font-bold text-muted tabular-nums">5</span>
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="all" className="gap-2.5 px-3">
                <InboxIcon size={12} />
                <span className="font-bold text-muted tabular-nums">24</span>
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
        <div className="flex items-center gap-1">
          <SearchField fullWidth aria-label="Search by name">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="Search by name" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ToggleButton aria-label="Filters" isIconOnly>
            <FilterIcon width={12} />
          </ToggleButton>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <HeroTicketCard
          title="How do I make a Hack Club?"
          user="Devarsh"
          replies={2}
          status={activeStatus}
          tags={["clubs", "urgent"]}
          time="2:14 PM"
          active
        />
        <HeroTicketCard
          title="I need help with my grant"
          user="normalperson543"
          replies={1}
          status="assigned"
          tags={["grants"]}
          time="11:02 AM"
        />
        <HeroTicketCard
          title="My project hasn't been reviewed"
          user="astra celestine"
          replies={3}
          status="resolved"
          tags={["shipping"]}
          time="9:40 AM"
        />
        <HeroTicketCard
          title="I hava question about shipping my project"
          user="swn"
          replies={0}
          status="open"
          tags={["shipping"]}
          time="8:15 AM"
          isNew
        />
      </div>
    </div>
  );
}

const HERO_TICKET_STATUS = {
  open: { label: "Open", icon: CircleDashedIcon, className: "text-warning" },
  assigned: { label: "Assigned", icon: CircleIcon, className: "text-blue-500" },
  resolved: { label: "Resolved", icon: CheckIcon, className: "text-success" },
};

function HeroTicketCard({
  title,
  user,
  replies,
  status,
  tags,
  time,
  active = false,
  isNew = false,
}: {
  title: string;
  user: string;
  replies: number;
  status: "open" | "assigned" | "resolved";
  tags: string[];
  time: string;
  active?: boolean;
  isNew?: boolean;
}) {
  const statusInfo = HERO_TICKET_STATUS[status];
  const StatusIcon = statusInfo.icon;

  return (
    <Card
      className={`flex-row items-start gap-2 rounded-3xl p-2.5 shadow-sm ${active ? "bg-accent-soft" : ""}`}
    >
      <Avatar size="sm" className="size-6 shrink-0">
        <Avatar.Fallback>{user[0].toUpperCase()}</Avatar.Fallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-medium">{title}</span>
        <span className="font-medium text-muted">
          {replies} repl{replies === 1 ? "y" : "ies"}
        </span>
        <div
          className={`flex items-center gap-1 font-medium ${statusInfo.className}`}
        >
          <StatusIcon className="size-3.5 shrink-0" />
          {statusInfo.label}
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {tags.map((t) => (
              <Chip key={t} size="sm">
                {t}
              </Chip>
            ))}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <span className="whitespace-nowrap font-medium text-muted">{time}</span>
        {isNew && (
          <Chip size="sm" color="accent" variant="primary">
            New
          </Chip>
        )}
      </div>
    </Card>
  );
}

function HeroPost({
  username,
  label,
  message,
  helper = false,
}: {
  username: string;
  label: "OP" | "Helper";
  message: string;
  helper?: boolean;
}) {
  return (
    <div
      className={`flex min-w-0 gap-3 ${helper ? "justify-end" : "items-start"}`}
    >
      {!helper && (
        <Avatar size="sm">
          <Avatar.Fallback>{username[0].toUpperCase()}</Avatar.Fallback>
        </Avatar>
      )}
      <div
        className={`flex min-w-0 max-w-[80%] flex-col gap-1 ${helper ? "items-end" : "items-start"}`}
      >
        <div
          className={`break-words rounded-3xl px-4 py-3 ${helper ? "bg-accent text-accent-foreground" : "bg-default text-default-foreground"}`}
        >
          {message}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-1 text-muted">
          <span className="font-medium">{username}</span>
          <Chip color={helper ? "success" : "accent"} variant="primary">
            {label}
          </Chip>
          <span>Just now</span>
        </div>
      </div>
    </div>
  );
}

function AnimatedCounter({ end }: { end: number }) {
  // this part is claude code but i didn't spend too much time on it
  const motionValue = useMotionValue(0);
  const spring = useSpring(motionValue, {
    damping: 30,
    stiffness: 100,
  });
  const display = useTransform(spring, (v) => Math.round(v).toLocaleString());

  useEffect(() => {
    motionValue.set(end);
  }, [end, motionValue]);
  return <motion.span>{display}</motion.span>;
}

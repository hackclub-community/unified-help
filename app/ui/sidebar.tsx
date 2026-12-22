"use client";

import {
  Avatar,
  Button,
  Drawer,
  Dropdown,
  Kbd,
  Label,
  ListBox,
  Select,
  Spinner,
  Switch,
  useTheme,
} from "@heroui/react";
import useSWR from "swr";
import { Program } from "@/generated/prisma/client";
import { fetcher } from "@/app/lib/swr";
import { REFRESH_INTERVAL } from "@/app/lib/constants";
import { getUser } from "@/app/lib/data";
import { authClient } from "@/app/lib/auth-client";
import { useNotificationPermission } from "@/app/lib/use-notification-permission";
import { ProgramWithAssignees, TicketTabCountsResponse } from "@/app/lib/types";
import CommandPalette from "@/app/ui/command-palette";
import {
  ArrowLeftIcon,
  BellIcon,
  BotIcon,
  HomeIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LogInIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PodiumIcon,
  RocketIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
  UsersRoundIcon,
} from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useResizableWidth } from "@/app/lib/use-resizable-width";

const SIDEBAR_COLLAPSED_KEY = "dashboard-sidebar-collapsed";
const COLLAPSED_WIDTH = 56;
const collapsedListeners = new Set<() => void>();

function subscribeCollapsed(onChange: () => void) {
  collapsedListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    collapsedListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribeCollapsed,
    () => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true",
    () => false,
  );
  const toggle = () => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(!collapsed));
    collapsedListeners.forEach((listener) => listener());
  };
  return [collapsed, toggle] as const;
}

export default function Sidebar({
  programId,
  programName = "Program",
}: {
  programId?: string;
  programName?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const { resolvedTheme, setTheme } = useTheme("dark");
  const { permission, requestPermission } = useNotificationPermission();
  const showEnableNotifications =
    permission !== "granted" && permission !== "unsupported";
  const { data: session, isPending: isSessionPending } =
    authClient.useSession();
  const [signingIn, setSigningIn] = useState(false);
  async function handleSignIn() {
    setSigningIn(true);
    const { error } = await authClient.signIn.oauth2({
      providerId: "hackclub",
      callbackURL: "/dashboard",
    });
    if (error) setSigningIn(false);
  }
  const { data: user } = useSWR(
    session?.user.id ? `user-${session.user.id}` : null,
    () => getUser(session!.user.id),
  );
  const isHQ = session?.user.email?.toLowerCase().endsWith("@hackclub.com");
  const { data: programs } = useSWR<Program[]>("/api/programs/list", fetcher);
  const { data: tabCounts } = useSWR<TicketTabCountsResponse>(
    `/api/programs/${programId ?? "all"}/tab-counts`,
    fetcher,
    { refreshInterval: REFRESH_INTERVAL },
  );
  const { data: programInfo } = useSWR<ProgramWithAssignees>(
    programId && programId !== "all" ? `/api/programs/${programId}/info` : null,
    fetcher,
  );
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
  const [isAnimating, setIsAnimating] = useState(false);
  const animationTimer = useRef<number | undefined>(undefined);
  const asideRef = useRef<HTMLElement>(null);
  const { width, handleProps } = useResizableWidth({
    storageKey: "dashboard-sidebar-width",
    min: 180,
    max: 400,
    panelRef: asideRef,
  });
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setIsMobileNavOpen(false);
  }
  function handleToggleCollapsed() {
    setIsAnimating(true);
    toggleCollapsed();
    window.clearTimeout(animationTimer.current);
    animationTimer.current = window.setTimeout(
      () => setIsAnimating(false),
      300,
    );
  }
  const isAll = programId === "all";
  const scopeId = programId ?? "all";
  const inboxHref = `/dashboard/programs/${scopeId}`;
  const direction = programId ? 1 : -1;

  const isOutsideProgram = !programId || isAll;
  const isOrganizer =
    !!user?.isAdmin ||
    !!user?.programsOrganizing.some((p) => p.id === programId);

  const navItems = [
    {
      label: "Home",
      href: "/dashboard",
      icon: <HomeIcon size={16} />,
      outsideProgramOnly: true,
    },
    {
      label: "Dashboard",
      href:
        programId && !isAll
          ? `/dashboard/programs/${programId}`
          : "/dashboard/programs/all",
      icon: <LayoutDashboardIcon size={16} />,
    },
    {
      label: "Inbox",
      href: `/dashboard/programs/${scopeId}/tickets`,
      icon: <InboxIcon size={16} />,
      count: tabCounts?.counts.mine,
    },
    {
      label: "People",
      href: `/dashboard/programs/${programId}/people`,
      icon: <UsersRoundIcon size={16} />,
      count: programInfo?.assignedUsers.length,
      programOnly: true,
      organizerOnly: true,
    },
    {
      label: "Leaderboard",
      href: `/dashboard/programs/${scopeId}/leaderboard`,
      icon: <PodiumIcon size={16} />,
    },
    {
      label: "New program",
      href: "/dashboard/add-program",
      icon: <RocketIcon size={16} />,
      outsideProgramOnly: true,
    },
    {
      label: "Settings",
      href: `/dashboard/programs/${programId}/settings`,
      icon: <SettingsIcon size={16} />,
      programOnly: true,
    },
  ].filter(
    (item) =>
      (!item.programOnly || (programId && !isAll)) &&
      (!item.outsideProgramOnly || isOutsideProgram) &&
      (!item.organizerOnly || isOrganizer),
  );

  const panel = (collapsed: boolean, showCollapseToggle: boolean) => (
    <>
      <div className="relative overflow-hidden">
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.div
            key={programId ?? "all"}
            custom={direction}
            variants={{
              enter: (d: number) => ({ x: d * 24, opacity: 0 }),
              center: { x: 0, opacity: 1 },
              exit: (d: number) => ({ x: d * -24, opacity: 0 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="flex flex-col gap-2.5"
          >
            <div
              className={`flex items-center gap-1 ${collapsed ? "flex-col" : ""}`}
            >
              <Button
                isIconOnly
                variant="secondary"
                size="sm"
                aria-label="Back to dashboard"
                onPress={() => router.push("/dashboard")}
              >
                {programId ? (
                  <ArrowLeftIcon size={16} />
                ) : (
                  <Image
                    src="/assets/logo.svg"
                    width={16}
                    height={16}
                    alt="Unified Help logo"
                  />
                )}
              </Button>
              {!collapsed && (
                <Select
                  aria-label="Select program"
                  className="min-w-0 flex-1"
                  selectedKey={programId ?? "all"}
                  onSelectionChange={(key) => {
                    if (key === "all") router.push("/dashboard/programs/all");
                    else if (key !== null)
                      router.push(`/dashboard/programs/${key}`);
                  }}
                >
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      <ListBox.Item id="all" textValue="All programs">
                        All programs
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                      {(programs ?? []).map((p) => (
                        <ListBox.Item key={p.id} id={p.id} textValue={p.name}>
                          <div className="flex items-center gap-2">
                            <Avatar size="sm" className="size-4">
                              {p.logo && (
                                <Avatar.Image src={p.logo} alt={p.name} />
                              )}
                              <Avatar.Fallback>
                                {p.name.substring(0, 1)}
                              </Avatar.Fallback>
                            </Avatar>
                            {p.name}
                          </div>
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              )}
              {showCollapseToggle && (
                <Button
                  isIconOnly
                  variant="ghost"
                  size="sm"
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  onPress={handleToggleCollapsed}
                >
                  {collapsed ? (
                    <PanelLeftOpenIcon size={16} />
                  ) : (
                    <PanelLeftCloseIcon size={16} />
                  )}
                </Button>
              )}
            </div>

            {!collapsed && (
              <Button
                fullWidth
                variant="secondary"
                aria-label="Search"
                onPress={() => setIsPaletteOpen(true)}
                className="justify-start gap-2 px-3 font-normal text-muted"
              >
                <SearchIcon size={16} className="shrink-0" />
                <span className="flex-1 truncate text-left">
                  {isAll
                    ? "Search all programs"
                    : programId
                      ? `Search ${programName}`
                      : "Search across Hack Club"}
                </span>
                <Kbd>
                  <Kbd.Abbr keyValue="command" />
                  <Kbd.Content>K</Kbd.Content>
                </Kbd>
              </Button>
            )}

            <nav className="flex flex-col gap-2.5">
              {navItems.map((item) => {
                const isActive =
                  item.href === inboxHref || item.href === "/dashboard"
                    ? pathname === item.href
                    : pathname.startsWith(item.href);
                return (
                  <Button
                    key={item.label}
                    fullWidth
                    isIconOnly={collapsed}
                    aria-label={collapsed ? item.label : undefined}
                    variant={isActive ? "primary" : "ghost"}
                    className={
                      collapsed
                        ? `rounded-lg ${isActive ? "" : "text-muted"}`
                        : `justify-start px-4 font-medium ${isActive ? "rounded-lg" : "rounded-3xl text-muted"}`
                    }
                    onPress={() => {
                      setIsMobileNavOpen(false);
                      router.push(item.href);
                    }}
                  >
                    {item.icon}
                    {!collapsed && (
                      <>
                        <span className="flex-1 text-left">{item.label}</span>
                        {item.count !== undefined && (
                          <span className="font-bold">{item.count}</span>
                        )}
                      </>
                    )}
                  </Button>
                );
              })}
            </nav>
          </motion.div>
        </AnimatePresence>
      </div>

      {session?.user && (
        <Dropdown>
          <Button
            fullWidth
            variant="ghost"
            aria-label={collapsed ? "Account menu" : undefined}
            className={
              collapsed
                ? "h-16 justify-center rounded-3xl px-0"
                : "h-16 justify-start rounded-3xl px-4"
            }
          >
            <Avatar size="sm" className="size-6">
              <Avatar.Image
                src={`https://cachet.dunkirk.sh/users/${user?.slackUser?.id}/r`}
                alt="Profile picture"
              />
              <Avatar.Fallback>
                {(user?.slackUser?.username ?? "").substring(0, 1)}
              </Avatar.Fallback>
            </Avatar>
            {!collapsed && (
              <>
                <div className="flex flex-col gap-0.5 text-left font-medium">
                  <p>{user?.slackUser?.username ?? ""}</p>
                  <p className="text-muted">
                    {user?.isAdmin
                      ? "Admin account"
                      : isHQ
                        ? "HQ account"
                        : "My account"}
                  </p>
                </div>
              </>
            )}
          </Button>
          <Dropdown.Popover placement="top start">
            <Dropdown.Menu
              onAction={async (key) => {
                if (key === "signOut") {
                  await authClient.signOut();
                  router.push("/");
                  router.refresh();
                }
              }}
            >
              <Dropdown.Item
                id="profile"
                onClick={() =>
                  router.push(`/dashboard/profile/${user?.slackId}`)
                }
              >
                <Label>
                  <p className="text-muted">Signed in as </p>
                  {user?.slackUser?.username ?? ""}
                </Label>
              </Dropdown.Item>

              <Dropdown.Item id="theme" textValue="Toggle light and dark mode">
                <Switch
                  aria-label="Toggle light and dark mode"
                  isSelected={resolvedTheme === "light"}
                  onChange={(isLight) => setTheme(isLight ? "light" : "dark")}
                >
                  {({ isSelected }) => (
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb>
                          <Switch.Icon>
                            {isSelected ? (
                              <SunIcon size={12} />
                            ) : (
                              <MoonIcon size={12} />
                            )}
                          </Switch.Icon>
                        </Switch.Thumb>
                      </Switch.Control>
                      <Label>{isSelected ? "Light mode" : "Dark mode"}</Label>
                    </Switch.Content>
                  )}
                </Switch>
              </Dropdown.Item>

              <Dropdown.Item
                id="aiClients"
                onClick={() => router.push("/dashboard/ai-clients")}
              >
                <BotIcon width={16} />
                <Label>AI clients (MCP)</Label>
              </Dropdown.Item>

              {showEnableNotifications && (
                <Dropdown.Item
                  id="enableNotifications"
                  onClick={requestPermission}
                >
                  <BellIcon width={16} />
                  <Label>Enable notifications</Label>
                </Dropdown.Item>
              )}

              <Dropdown.Item id="signOut">
                <LogOutIcon width={16} />
                <Label>Sign out</Label>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      )}

      {!session?.user && !isSessionPending && (
        <Button
          fullWidth
          variant="ghost"
          aria-label={collapsed ? "Sign in" : undefined}
          isDisabled={signingIn}
          onPress={handleSignIn}
          className={
            collapsed
              ? "h-10 justify-center rounded-lg px-0"
              : "h-10 justify-start gap-2 rounded-3xl px-4 font-medium"
          }
        >
          {signingIn ? (
            <Spinner color="current" size="sm" />
          ) : (
            <LogInIcon className="text-muted" size={16} />
          )}
          <p className="text-muted">
            {!collapsed && (signingIn ? "Signing in" : "Sign in")}
          </p>
        </Button>
      )}
    </>
  );

  const topBarTitle = isAll
    ? "All programs"
    : programId
      ? programName
      : "Unified Help";

  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-accent-background p-2 md:hidden">
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label="Open navigation"
          onPress={() => setIsMobileNavOpen(true)}
        >
          <MenuIcon size={16} />
        </Button>
        <p className="min-w-0 flex-1 truncate font-medium">{topBarTitle}</p>
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label="Search"
          onPress={() => setIsPaletteOpen(true)}
        >
          <SearchIcon size={16} />
        </Button>
      </div>
      <aside
        ref={asideRef}
        style={
          collapsed
            ? { width: COLLAPSED_WIDTH }
            : width === null
              ? undefined
              : { width }
        }
        className={`hidden md:flex w-58.75 shrink-0 min-h-0 flex-col justify-between gap-2 p-2 bg-background ${isAnimating ? "transition-[width] duration-300 ease-out motion-reduce:transition-none" : ""}`}
      >
        {panel(collapsed, true)}
      </aside>
      <Drawer isOpen={isMobileNavOpen} onOpenChange={setIsMobileNavOpen}>
        <Drawer.Backdrop>
          <Drawer.Content placement="left">
            <Drawer.Dialog className="h-full w-72 max-w-[85vw] p-2">
              <Drawer.Heading className="sr-only">Navigation</Drawer.Heading>
              <div className="flex min-h-0 flex-1 flex-col justify-between gap-2">
                {panel(false, false)}
              </div>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>
      <CommandPalette
        isOpen={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
        programId={programId}
      />
      {!collapsed && (
        <div
          {...handleProps}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize dashboard sidebar"
          tabIndex={0}
          className="hidden md:block w-1.5 shrink-0 self-stretch cursor-col-resize touch-none rounded-full transition-colors hover:bg-accent-soft-hover focus-visible:bg-accent-soft-hover focus-visible:outline-none"
        />
      )}
    </>
  );
}

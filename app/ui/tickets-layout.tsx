"use client";

import { fetcher } from "@/app/lib/swr";
import { getShortTitle } from "@/app/lib/tools";
import {
  ProgramTicketsResponse,
  ProgramWithAssignees,
  TicketTabCountsResponse,
} from "@/app/lib/types";
import {
  parseTicketTab,
  TICKET_TABS,
  type TicketTab,
} from "@/app/lib/ticket-tabs";
import {
  Alert,
  Autocomplete,
  Avatar,
  Card,
  EmptyState,
  Key,
  Label,
  ListBox,
  SearchField,
  Select,
  Tabs,
  Tag,
  TagGroup,
  ToggleButton,
  useFilter,
  Chip,
  Skeleton,
  Popover,
} from "@heroui/react";
import Link from "next/link";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  FilterIcon,
  InboxIcon,
  UserRoundIcon,
  UserRoundXIcon,
} from "lucide-react";
import {
  CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ITEMS_PER_PAGE, REFRESH_INTERVAL } from "@/app/lib/constants";
import { useDebouncedCallback } from "use-debounce";
import { useResizableWidth } from "@/app/lib/use-resizable-width";
import { TicketListContext } from "@/app/lib/ticket-list-context";
let savedSidebarScrollTop = 0;

const TICKET_STATUS: Record<
  number,
  { label: string; icon: typeof CircleIcon; className: string }
> = {
  0: { label: "Open", icon: CircleDashedIcon, className: "text-warning" },
  1: { label: "Assigned", icon: CircleIcon, className: "text-blue-500" },
  2: { label: "Resolved", icon: CheckIcon, className: "text-success" },
};

const TICKET_TAB_LABELS: Record<TicketTab, string> = {
  mine: "My work",
  unassigned: "Unassigned",
  all: "All",
};

const TICKET_TAB_ICONS: Record<TicketTab, typeof CircleIcon> = {
  mine: UserRoundIcon,
  unassigned: UserRoundXIcon,
  all: InboxIcon,
};

// the status filter value a locked tab uses (every tab except "all")
const LOCKED_STATUS_FILTER = "0,1";

const TicketRowSkeleton = () => (
  <Card className="p-4 gap-3 flex-row items-start rounded-3xl shadow-sm">
    <Skeleton className="size-6 rounded-full shrink-0" />
    <div className="flex flex-col gap-2 w-full">
      <Skeleton className="h-4 w-3/4 rounded-md" />
      <Skeleton className="h-3 w-1/2 rounded-md" />
    </div>
  </Card>
);

export default function TicketsLayout({
  programId,
  children,
}: Readonly<{
  programId: string;
  children: React.ReactNode;
}>) {
  const params = useParams();
  const isAll = programId === "all";
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [searchTerm, setSearchTerm] = useState(
    () => searchParams.get("searchTerm") ?? "",
  );
  const [searchTermDebounced, setSearchTermDebounced] = useState(searchTerm);
  const [statusFilter, setStatusFilter] = useState(
    () => searchParams.get("statuses") ?? "0,1,2",
  );
  const [statusFilterDebounced, setStatusFilterDebounced] =
    useState(statusFilter);
  const [selectedUsers, setSelectedUsers] = useState<Key[]>(() => {
    const assigneeIds = searchParams.get("assigneeIds");
    return assigneeIds ? assigneeIds.split(",") : [];
  });
  const [selectedUsersDebounced, setSelectedUsersDebounced] =
    useState(selectedUsers);
  const [selectedTags, setSelectedTags] = useState<Key[]>(() => {
    const tagIds = searchParams.get("tagIds");
    return tagIds ? tagIds.split(",") : [];
  });
  const [selectedTagsDebounced, setSelectedTagsDebounced] =
    useState(selectedTags);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState(() => searchParams.get("order") ?? "desc");
  const [sortDebounced, setSortDebounced] = useState(sort);
  const [tab, setTab] = useState<TicketTab>(
    () => parseTicketTab(searchParams.get("tab")) ?? "mine",
  );
  const isLocked = tab !== "all";
  const isFirstLoad = useRef(true);
  const previousData = useRef<ProgramTicketsResponse | null>(null);
  // tickets that appeared since the last list reset, and new replies per ticket, until the ticket is opened
  const [newTicketIds, setNewTicketIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [unreadReplies, setUnreadReplies] = useState<Record<string, number>>(
    {},
  );
  const openTicketId = params.ticketId as string | undefined;
  const router = useRouter();
  const { width: listWidth, handleProps: listResizeHandleProps } =
    useResizableWidth({
      storageKey: "programs-sidebar-width",
      min: 280,
      max: 900,
      panelRef: sidebarRef,
    });

  // this useLayoutEffect thing was created with Claude
  useLayoutEffect(() => {
    if (sidebarRef.current) {
      sidebarRef.current.scrollTop = savedSidebarScrollTop;
    }
  });

  useEffect(() => {
    const newParams = new URLSearchParams();
    if (searchTermDebounced) {
      newParams.set("searchTerm", searchTermDebounced);
    }
    if (selectedUsersDebounced.length > 0) {
      newParams.set("assigneeIds", selectedUsersDebounced.join(","));
    }
    if (selectedTagsDebounced.length > 0) {
      newParams.set("tagIds", selectedTagsDebounced.join(","));
    }
    if (statusFilterDebounced !== "0,1,2") {
      newParams.set("statuses", statusFilterDebounced);
    }
    if (sortDebounced !== "desc") {
      newParams.set("order", sortDebounced);
    }
    if (tab !== "mine") {
      newParams.set("tab", tab);
    }

    const queryString = newParams.toString();
    const newUrl = queryString ? `${pathname}?${queryString}` : pathname;
    router.replace(newUrl, { scroll: false });
  }, [
    searchTermDebounced,
    selectedUsersDebounced,
    selectedTagsDebounced,
    statusFilterDebounced,
    sortDebounced,
    tab,
    pathname,
    router,
  ]);

  const { data: tabCounts } = useSWR<TicketTabCountsResponse>(
    `/api/programs/${programId}/tab-counts`,
    fetcher,
    { refreshInterval: REFRESH_INTERVAL },
  );

  const {
    data: program,
    error: programError,
    isLoading: programIsLoading,
  } = useSWR<ProgramWithAssignees>(
    isAll ? null : `/api/programs/${programId}/info`,
    fetcher,
  );

  const getTicketsKey = (
    pageIndex: number,
    previousPageData: ProgramTicketsResponse | null,
  ) => {
    if (previousPageData && previousPageData.tickets.length < ITEMS_PER_PAGE) {
      return null;
    }
    return `/api/programs/${programId}/?tab=${tab}&searchTerm=${encodeURIComponent(searchTermDebounced)}&assigneeIds=${selectedUsersDebounced.join(",")}&tagIds=${selectedTagsDebounced.join(",")}&statuses=${statusFilterDebounced}&order=${sortDebounced}&page=${pageIndex + 1}`;
  };

  const {
    data: ticketPages,
    error: programTicketsError,
    isLoading: programTicketsIsLoading,
    size,
    setSize,
  } = useSWRInfinite<ProgramTicketsResponse>(getTicketsKey, fetcher, {
    keepPreviousData: true,
    refreshInterval: REFRESH_INTERVAL,
    refreshWhenHidden: true,
    refreshWhenOffline: false,
    revalidateAll: true,
    onSuccess: (pages) => {
      const newData = pages[0];
      if (!newData) return;
      // This change detection was generated by Claude
      if (isFirstLoad.current) {
        isFirstLoad.current = false;
        previousData.current = newData;
        return;
      }

      const hasChanged =
        JSON.stringify(newData) !== JSON.stringify(previousData.current);

      if (hasChanged) {
        // This code inside the if statement was not generated by Claude.
        const newContent = newData.tickets.filter(
          (t) => !previousData.current?.tickets.some((p) => p.id === t.id),
        );
        setNewTicketIds(
          (prev) => new Set([...prev, ...newContent.map((t) => t.id)]),
        );
        const replyGains = newData.tickets.flatMap((t) => {
          const before = previousData.current?.tickets.find(
            (p) => p.id === t.id,
          );
          const gained = before ? t._count.replies - before._count.replies : 0;
          return gained > 0 ? [[t.id, gained] as const] : [];
        });
        if (replyGains.length > 0) {
          setUnreadReplies((prev) => {
            const next = { ...prev };
            for (const [id, gained] of replyGains) {
              next[id] = (next[id] ?? 0) + gained;
            }
            return next;
          });
        }
        if (Notification.permission === "granted") {
          const messages = newContent.filter(
            (m) =>
              new Date().getTime() - new Date(m.dateCreated).getTime() <=
              300000,
          );
          if (messages.length === 1) {
            const n = new Notification(
              `New ${messages[0].program.name} ticket from ${messages[0].slackUser.username}`,
              {
                body: messages[0].message,
                icon: messages[0].program.logo ?? undefined,
              },
            );
            n.onclick = () => {
              window.focus();
              n.close();
              router.push(
                `/dashboard/programs/${messages[0].programId}/tickets/${messages[0].id}`,
              );
            };
          } else if (messages.length > 1) {
            const n = new Notification(
              `New ${isAll ? "" : `${program ? program.name : "program"} `}tickets`,
              {
                body: `You have ${messages.length} new tickets.`,
                icon: messages[messages.length - 1].program.logo ?? undefined,
              },
            );
            n.onclick = () => {
              window.focus();
              n.close();
              router.push(
                `/dashboard/programs/${messages[messages.length - 1].programId}/tickets/${messages[messages.length - 1].id}`,
              );
            };
          }
        }
      }

      previousData.current = newData;
    },
  });

  const listQuery = [
    programId,
    tab,
    searchTermDebounced,
    selectedUsersDebounced.join(","),
    selectedTagsDebounced.join(","),
    statusFilterDebounced,
    sortDebounced,
  ].join("|");

  useEffect(() => {
    // a different query swaps the whole list, so don't notify about its tickets as new
    isFirstLoad.current = true;
  }, [listQuery]);

  // opening a ticket clears its indicators
  if (
    openTicketId &&
    (newTicketIds.has(openTicketId) || openTicketId in unreadReplies)
  ) {
    const nextNewTicketIds = new Set(newTicketIds);
    nextNewTicketIds.delete(openTicketId);
    const nextUnreadReplies = { ...unreadReplies };
    delete nextUnreadReplies[openTicketId];
    setNewTicketIds(nextNewTicketIds);
    setUnreadReplies(nextUnreadReplies);
  }

  const handleSearch = useDebouncedCallback(() => {
    setSearchTermDebounced(searchTerm);
    setStatusFilterDebounced(statusFilter);
    setSelectedUsersDebounced(selectedUsers);
    setSelectedTagsDebounced(selectedTags);
    setSortDebounced(sort);
  }, 500);

  const uniqueTickets = [
    ...new Map(
      (ticketPages ?? []).flatMap((p) => p.tickets).map((t) => [t.id, t]),
    ).values(),
  ];
  const hasMore = (ticketPages?.at(-1)?.tickets.length ?? 0) === ITEMS_PER_PAGE;
  const isLoadingMore = hasMore && (ticketPages?.length ?? 0) < size;

  // Shared with the open ticket so it can step through this list.
  const listTotal = ticketPages?.[0]?.total ?? 0;
  const listState = {
    items: uniqueTickets.map((t) => ({ id: t.id, programId: t.programId })),
    total: listTotal,
    hasMore: uniqueTickets.length < listTotal,
    isLoadingMore,
    loadMore: () => {
      if (!isLoadingMore && uniqueTickets.length < listTotal) {
        setSize((s) => s + 1);
      }
    },
  };

  // Keep the open ticket's row in view when navigating with the keyboard.
  useEffect(() => {
    if (!openTicketId) return;
    document
      .querySelector(`[data-ticket-row="${openTicketId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [openTicketId, ticketPages?.length]);

  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = sidebarRef.current;
    if (!sentinel || !root || !hasMore || isLoadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setSize((s) => s + 1);
        }
      },
      { root, rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, setSize]);

  const { contains } = useFilter({ sensitivity: "base" });

  const onRemoveUserTags = (keys: Set<Key>) => {
    // from heroUI docs
    setSelectedUsers((prev) => prev.filter((key) => !keys.has(key)));
    handleSearch();
  };

  const onRemoveTicketTags = (keys: Set<Key>) => {
    // from heroUI docs
    setSelectedTags((prev) => prev.filter((key) => !keys.has(key)));
    handleSearch();
  };

  function handleChangeStatusFilter(newValue: string) {
    setStatusFilter(newValue);
  }
  function handleChangeSort(newValue: string) {
    setSort(newValue);
  }
  function handleChangeTab(newTab: TicketTab) {
    if (newTab === tab) return;
    setTab(newTab);
  }

  return (
    <div className="flex w-full text-sm flex-1 min-h-0">
      <div
        ref={sidebarRef}
        onScroll={(e) => {
          savedSidebarScrollTop = e.currentTarget.scrollTop; // this was also Claude
        }}
        style={
          listWidth === null
            ? undefined
            : ({ "--tickets-list-width": `${listWidth}px` } as CSSProperties)
        }
        className={`flex flex-col gap-2 w-full md:w-[var(--tickets-list-width,50%)] min-h-0 min-w-0 overflow-y-auto relative ${openTicketId ? "max-md:hidden" : ""}`}
      >
        <div className="@container bg-background p-4 pb-2 flex flex-col gap-1 sticky top-0 z-10">
          <Tabs
            // Remount once the stored sidebar width is known. Otherwise the indicator
            // measures the tabs at the default width, then the labels hide and it stays too big.
            key={listWidth === null ? "unsized" : "sized"}
            selectedKey={tab}
            onSelectionChange={(key) =>
              handleChangeTab(String(key) as TicketTab)
            }
            className="w-full"
          >
            <Tabs.ListContainer>
              <Tabs.List aria-label="Ticket views">
                {TICKET_TABS.map((t) => {
                  const TabIcon = TICKET_TAB_ICONS[t];
                  return (
                    <Tabs.Tab
                      key={t}
                      id={t}
                      aria-label={TICKET_TAB_LABELS[t]}
                      className="gap-2.5 px-3"
                    >
                      <TabIcon size={16} />
                      <span className="flex items-center gap-2">
                        <span className="hidden @[30rem]:inline">
                          {TICKET_TAB_LABELS[t]}
                        </span>
                        <span className="font-bold text-muted tabular-nums">
                          {tabCounts?.counts[t] ?? "–"}
                        </span>
                      </span>
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  );
                })}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>
          <div className="flex gap-2 items-center">
            <SearchField
              fullWidth
              aria-label="Search by name"
              value={searchTerm}
              onChange={(value) => {
                setSearchTerm(value);
                handleSearch();
              }}
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder="Search by name" />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
            <Popover>
              <ToggleButton
                isSelected={showFilters}
                onChange={setShowFilters}
                isIconOnly
              >
                <FilterIcon />
              </ToggleButton>
              <Popover.Content>
                <Popover.Dialog>
                <div className="flex flex-col gap-1">
                  {!isAll && (
                    <>
                      <Autocomplete
                        placeholder="Select assignees"
                        selectionMode="multiple"
                        isDisabled={isLocked}
                        value={isLocked ? [] : selectedUsers}
                        onChange={(keys) => {
                          setSelectedUsers(keys);
                          handleSearch();
                        }}
                      >
                        <Label>Assignees</Label>
                        <Autocomplete.Trigger>
                          <Autocomplete.Value>
                            {({
                              defaultChildren,
                              isPlaceholder,
                              state,
                            }: {
                              defaultChildren?: React.ReactNode;
                              isPlaceholder: boolean;
                              state: { selectedItems: readonly { key: Key }[] };
                            }) => {
                              if (isLocked) {
                                return tab === "mine"
                                  ? (tabCounts?.signedInUser?.username ?? "You")
                                  : "No one";
                              }
                              if (
                                isPlaceholder ||
                                state.selectedItems.length === 0
                              ) {
                                return defaultChildren;
                              }
                              const selectedItemsKeys = state.selectedItems.map(
                                (item) => item.key,
                              );
                              return (
                                <TagGroup size="sm" onRemove={onRemoveUserTags}>
                                  <TagGroup.List>
                                    {selectedItemsKeys.map((selectedItemKey) => {
                                      const item = program?.assignedUsers.find(
                                        (s) => s.id === selectedItemKey,
                                      );
                                      if (!item) return null;
                                      return (
                                        <Tag key={item.id} id={item.id}>
                                          {item.username}
                                        </Tag>
                                      );
                                    })}
                                  </TagGroup.List>
                                </TagGroup>
                              );
                            }}
                          </Autocomplete.Value>
                          <Autocomplete.Indicator />
                        </Autocomplete.Trigger>
                        <Autocomplete.Popover>
                          <Autocomplete.Filter filter={contains}>
                            <SearchField
                              autoFocus
                              name="search"
                              variant="secondary"
                            >
                              <SearchField.Group>
                                <SearchField.SearchIcon />
                                <SearchField.Input placeholder="Search..." />
                                <SearchField.ClearButton />
                              </SearchField.Group>
                            </SearchField>
                            <ListBox
                              renderEmptyState={() => (
                                <EmptyState>No results found</EmptyState>
                              )}
                            >
                              {program &&
                                !programError &&
                                !programIsLoading &&
                                program?.assignedUsers.map((user) => (
                                  <ListBox.Item
                                    key={user.id}
                                    id={user.id}
                                    textValue={user.username}
                                  >
                                    {user.username}
                                    <ListBox.ItemIndicator />
                                  </ListBox.Item>
                                ))}
                            </ListBox>
                          </Autocomplete.Filter>
                        </Autocomplete.Popover>
                      </Autocomplete>
                      <Autocomplete
                        placeholder="Select tags"
                        selectionMode="multiple"
                        value={selectedTags}
                        onChange={(keys) => {
                          setSelectedTags(keys);
                          handleSearch();
                        }}
                      >
                        <Label>Tags</Label>
                        <Autocomplete.Trigger>
                          <Autocomplete.Value>
                            {({
                              defaultChildren,
                              isPlaceholder,
                              state,
                            }: {
                              defaultChildren?: React.ReactNode;
                              isPlaceholder: boolean;
                              state: { selectedItems: readonly { key: Key }[] };
                            }) => {
                              if (
                                isPlaceholder ||
                                state.selectedItems.length === 0
                              ) {
                                return defaultChildren;
                              }
                              const selectedItemsKeys = state.selectedItems.map(
                                (item) => item.key,
                              );
                              return (
                                <TagGroup size="sm" onRemove={onRemoveTicketTags}>
                                  <TagGroup.List>
                                    {selectedItemsKeys.map((selectedItemKey) => {
                                      const item = program?.tags.find(
                                        (s) => s.id === selectedItemKey,
                                      );
                                      if (!item) return null;
                                      return (
                                        <Tag key={item.id} id={item.id}>
                                          {item.name}
                                        </Tag>
                                      );
                                    })}
                                  </TagGroup.List>
                                </TagGroup>
                              );
                            }}
                          </Autocomplete.Value>
                          <Autocomplete.Indicator />
                        </Autocomplete.Trigger>
                        <Autocomplete.Popover>
                          <Autocomplete.Filter filter={contains}>
                            <SearchField
                              autoFocus
                              name="search"
                              variant="secondary"
                            >
                              <SearchField.Group>
                                <SearchField.SearchIcon />
                                <SearchField.Input placeholder="Search..." />
                                <SearchField.ClearButton />
                              </SearchField.Group>
                            </SearchField>
                            <ListBox
                              renderEmptyState={() => (
                                <EmptyState>No results found</EmptyState>
                              )}
                            >
                              {program &&
                                !programError &&
                                !programIsLoading &&
                                program?.tags.map((tag) => (
                                  <ListBox.Item
                                    key={tag.id}
                                    id={tag.id}
                                    textValue={tag.name}
                                  >
                                    {tag.name}
                                    <ListBox.ItemIndicator />
                                  </ListBox.Item>
                                ))}
                            </ListBox>
                          </Autocomplete.Filter>
                        </Autocomplete.Popover>
                      </Autocomplete>
                    </>
                  )}
                  <div className="flex gap-4">
                    <Select
                      onChange={(key) => {
                        if (key !== null) {
                          handleChangeStatusFilter(String(key));
                          handleSearch();
                        }
                      }}
                      value={isLocked ? LOCKED_STATUS_FILTER : statusFilter}
                      isDisabled={isLocked}
                      className="w-1/2"
                    >
                      <Label>Status</Label>
                      <Select.Trigger>
                        <Select.Value />
                        <Select.Indicator />
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="0,1,2" value="0,1,2">
                            All statuses
                          </ListBox.Item>
                          <ListBox.Item id="0,1" value="0,1">
                            Open or assigned
                          </ListBox.Item>
                          <ListBox.Item id="0" value="0">
                            Open
                          </ListBox.Item>
                          <ListBox.Item id="1" value="1">
                            Assigned
                          </ListBox.Item>
                          <ListBox.Item id="2" value="2">
                            Resolved
                          </ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                    <Select
                      onChange={(key) => {
                        if (key !== null) {
                          handleChangeSort(String(key));
                          handleSearch();
                        }
                      }}
                      value={sort}
                      className="w-1/2"
                    >
                      <Label>Sort by</Label>
                      <Select.Trigger>
                        <Select.Value />
                        <Select.Indicator />
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item id="asc" value="asc">
                            Ascending
                          </ListBox.Item>
                          <ListBox.Item id="desc" value="desc">
                            Descending
                          </ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                  </div>
                </div>
                </Popover.Dialog>
              </Popover.Content>
            </Popover>
          </div>
        </div>
        <div className="flex flex-col gap-2 p-4 pt-2">
          {(!ticketPages || programTicketsIsLoading) &&
            !programTicketsError &&
            [0, 1, 2, 3, 4].map((i) => <TicketRowSkeleton key={i} />)}
          {programError && (
            <Alert status="danger">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>
                  There was a problem fetching these tickets
                </Alert.Title>
                <Alert.Description>
                  Please try again by refreshing.
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}
          {ticketPages &&
            !programTicketsIsLoading &&
            !programTicketsError &&
            uniqueTickets.length === 0 && (
              <p className="text-muted w-full text-center">No results found.</p>
            )}
          {ticketPages &&
            !programTicketsIsLoading &&
            !programTicketsError &&
            uniqueTickets.map((ticket) => {
              const status = TICKET_STATUS[ticket.status];
              const StatusIcon = status.icon;
              const title = getShortTitle(ticket.message);
              const created = new Date(ticket.dateCreated);
              const isToday =
                created.toDateString() === new Date().toDateString();
              const isNewTicket = newTicketIds.has(ticket.id);
              const unread = unreadReplies[ticket.id] ?? 0;
              return (
                <Link
                  href={`/dashboard/programs/${ticket.programId}/tickets/${ticket.id}`}
                  key={ticket.id}
                  data-ticket-row={ticket.id}
                  scroll={false}
                  className="block rounded-3xl"
                >
                  <Card
                    className={`p-4 gap-3 flex-row items-start rounded-3xl shadow-sm transition-colors hover:bg-accent-soft-hover ${params.ticketId === ticket.id ? "bg-accent-soft" : ""} ${isNewTicket ? "animate-arrive" : ""}`}
                  >
                    <Avatar size="sm" className="size-6 shrink-0">
                      <Avatar.Image
                        src={`https://cachet.dunkirk.sh/users/${ticket.slackUser.id}/r`}
                        alt="Profile picture"
                      />
                      <Avatar.Fallback>
                        {ticket.slackUser.username.substring(0, 1)}
                      </Avatar.Fallback>
                    </Avatar>
                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                      {title.length > 0 ? (
                        <span className="font-medium text-foreground truncate">
                          {title}
                        </span>
                      ) : (
                        <span className="font-medium text-muted italic">
                          [No title provided]
                        </span>
                      )}
                      <span className="font-medium text-muted">
                        {ticket._count.replies} repl
                        {ticket._count.replies === 1 ? "y" : "ies"}
                      </span>
                      <div
                        className={`flex items-center gap-2 font-medium ${status.className}`}
                      >
                        <StatusIcon className="size-4 shrink-0" />
                        {status.label}
                      </div>
                      {ticket.tag.length > 0 && (
                        <div className="flex flex-wrap gap-2 items-center">
                          {ticket.tag.map((t) => (
                            <Chip key={t.id} size="sm">
                              {t.name}
                            </Chip>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      {isAll && (
                        <span
                          title={ticket.program.name}
                          aria-label={`From ${ticket.program.name}`}
                        >
                          <Avatar size="sm" className="size-5 rounded-lg">
                            {ticket.program.logo && (
                              <Avatar.Image
                                src={ticket.program.logo}
                                alt={ticket.program.name}
                              />
                            )}
                            <Avatar.Fallback>
                              {ticket.program.name.substring(0, 1)}
                            </Avatar.Fallback>
                          </Avatar>
                        </span>
                      )}
                      <span className="font-medium text-muted whitespace-nowrap">
                        {isToday
                          ? created.toLocaleTimeString([], {
                              hour: "numeric",
                              minute: "2-digit",
                            })
                          : created.toLocaleDateString()}
                      </span>
                      {(isNewTicket || unread > 0) && (
                        <Chip size="sm" color="accent" variant="primary">
                          {isNewTicket ? "New" : `${unread} new`}
                        </Chip>
                      )}
                    </div>
                  </Card>
                </Link>
              );
            })}
          {isLoadingMore &&
            [0, 1, 2].map((i) => <TicketRowSkeleton key={`more-${i}`} />)}
          <div ref={sentinelRef} />
        </div>
      </div>
      <div
        {...listResizeHandleProps}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize programs sidebar"
        tabIndex={0}
        className="max-md:hidden w-1.5 shrink-0 self-stretch cursor-col-resize touch-none rounded-full transition-colors hover:bg-accent-soft-hover focus-visible:bg-accent-soft-hover focus-visible:outline-none"
      />
      <div
        className={`flex flex-col gap-4 w-full min-w-0 min-h-0 overflow-hidden ${openTicketId ? "" : "max-md:hidden"}`}
      >
        <TicketListContext.Provider value={listState}>
          {children}
        </TicketListContext.Provider>
      </div>
    </div>
  );
}

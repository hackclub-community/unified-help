"use client";

import {
  Avatar,
  Chip,
  Description,
  Header,
  Input,
  Kbd,
  Label,
  ListBox,
  Modal,
  type Key,
} from "@heroui/react";
import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion, MotionConfig } from "motion/react";
import useSWR from "swr";
import { useDebounce } from "use-debounce";
import { fetcher } from "@/app/lib/swr";
import { SidebarSearchResponse } from "@/app/lib/types";

export default function CommandPalette({
  isOpen,
  onOpenChange,
  programId,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  programId?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<Key | null>(null);
  const [debouncedQuery] = useDebounce(query.trim(), 300);
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null);
  const [contentHeight, setContentHeight] = useState<number>();
  useEffect(() => {
    if (!contentEl) return;
    const observer = new ResizeObserver(([entry]) =>
      setContentHeight(entry.borderBoxSize[0].blockSize),
    );
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [contentEl]);
  const { data: results, isLoading } = useSWR<SidebarSearchResponse>(
    debouncedQuery
      ? `/api/search?searchTerm=${encodeURIComponent(debouncedQuery)}&programId=${programId ?? "all"}`
      : null,
    fetcher,
    { keepPreviousData: true },
  );

  const hrefs = new Map<string, string>();
  results?.programs.forEach((p) =>
    hrefs.set(`program:${p.id}`, `/dashboard/programs/${p.id}`),
  );
  results?.tickets.forEach((t) =>
    hrefs.set(`ticket:${t.id}`, `/dashboard/programs/${t.program.id}/tickets/${t.id}`),
  );
  results?.users.forEach((u) =>
    hrefs.set(`user:${u.id}`, `/dashboard/profile/${u.id}`),
  );
  const keys = [...hrefs.keys()];
  const currentKey =
    activeKey !== null && hrefs.has(String(activeKey))
      ? String(activeKey)
      : (keys[0] ?? null);

  function handleOpenChange(open: boolean) {
    if (!open) {
      setQuery("");
      setActiveKey(null);
    }
    onOpenChange(open);
  }

  function itemClass(key: string) {
    return `rounded-xl ${currentKey === key ? "bg-accent-soft" : ""}`;
  }

  function open(href: string) {
    handleOpenChange(false);
    router.push(href);
  }

  function moveActive(step: number) {
    if (keys.length === 0 || currentKey === null) return;
    const index = keys.indexOf(currentKey);
    const next = Math.min(Math.max(index + step, 0), keys.length - 1);
    setActiveKey(keys[next]);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (currentKey !== null) {
        open(hrefs.get(currentKey)!);
      } else if (query.trim()) {
        open(`/dashboard/search?searchTerm=${encodeURIComponent(query.trim())}`);
      }
    }
  }

  return (
    <Modal.Backdrop
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      variant="blur"
    >
      <Modal.Container placement="center" size="lg" className="max-w-2xl">
        <Modal.Dialog
          aria-label="Search"
          className="w-full border-0 bg-transparent p-0 shadow-none"
        >
          <MotionConfig reducedMotion="user">
          <div className="flex w-full flex-col overflow-hidden rounded-3xl bg-surface shadow-surface">
            <div className="flex items-center gap-3 border-b border-border p-4">
              <SearchIcon size={18} className="shrink-0 text-muted" />
              <Input
                type="text"
                variant="secondary"
                autoFocus
                fullWidth
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveKey(null);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search programs, tickets, and profiles"
              />
            </div>
            <motion.div
              animate={{ height: contentHeight ?? "auto" }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="max-h-[60vh] overflow-y-auto"
            >
            <div ref={setContentEl} className="p-2">
              {keys.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted">
                  {query.trim().length === 0
                    ? "Type to search programs, tickets, and profiles"
                    : isLoading || query.trim() !== debouncedQuery
                      ? "Searching..."
                      : "No results found"}
                </p>
              ) : (
                <ListBox
                  aria-label="Search results"
                  selectionMode="none"
                  onAction={(key) => open(hrefs.get(String(key))!)}
                  className="w-full p-0"
                >
                  {results?.programs.length ? (
                    <ListBox.Section>
                      <Header className="px-3 pt-2 pb-1 text-xs font-medium text-muted">
                        Programs
                      </Header>
                      {results.programs.map((program) => (
                        <ListBox.Item
                          key={`program:${program.id}`}
                          id={`program:${program.id}`}
                          textValue={program.name}
                          className={itemClass(`program:${program.id}`)}
                        >
                          <Avatar size="sm" className="size-6">
                            {program.logo && (
                              <Avatar.Image src={program.logo} alt={program.name} />
                            )}
                            <Avatar.Fallback>
                              {program.name.substring(0, 1)}
                            </Avatar.Fallback>
                          </Avatar>
                          <Label className="block min-w-0 truncate text-sm">
                            {program.name}
                          </Label>
                        </ListBox.Item>
                      ))}
                    </ListBox.Section>
                  ) : null}
                  {results?.tickets.length ? (
                    <ListBox.Section>
                      <Header className="px-3 pt-2 pb-1 text-xs font-medium text-muted">
                        Tickets
                      </Header>
                      {results.tickets.map((ticket) => (
                        <ListBox.Item
                          key={`ticket:${ticket.id}`}
                          id={`ticket:${ticket.id}`}
                          textValue={ticket.message}
                          className={itemClass(`ticket:${ticket.id}`)}
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                            <Label className="block min-w-0 truncate text-sm">
                              {ticket.message}
                            </Label>
                            <Description className="block min-w-0 truncate text-xs text-muted">
                              {ticket.program.name} · {ticket.slackUser.username}
                            </Description>
                          </div>
                          <Chip
                            size="sm"
                            variant="primary"
                            className="shrink-0"
                            color={
                              ticket.status === 0
                                ? "warning"
                                : ticket.status === 1
                                  ? "accent"
                                  : "success"
                            }
                          >
                            {ticket.status === 0
                              ? "Open"
                              : ticket.status === 1
                                ? "Assigned"
                                : "Resolved"}
                          </Chip>
                        </ListBox.Item>
                      ))}
                    </ListBox.Section>
                  ) : null}
                  {results?.users.length ? (
                    <ListBox.Section>
                      <Header className="px-3 pt-2 pb-1 text-xs font-medium text-muted">
                        Profiles
                      </Header>
                      {results.users.map((user) => (
                        <ListBox.Item
                          key={`user:${user.id}`}
                          id={`user:${user.id}`}
                          textValue={user.username}
                          className={itemClass(`user:${user.id}`)}
                        >
                          <Avatar size="sm" className="size-6">
                            <Avatar.Image
                              src={`https://cachet.dunkirk.sh/users/${user.id}/r`}
                              alt={user.username}
                            />
                            <Avatar.Fallback>
                              {user.username.substring(0, 1)}
                            </Avatar.Fallback>
                          </Avatar>
                          <Label className="block min-w-0 truncate text-sm">
                            {user.username}
                          </Label>
                        </ListBox.Item>
                      ))}
                    </ListBox.Section>
                  ) : null}
                </ListBox>
              )}
            </div>
            </motion.div>
            <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-xs text-muted">
              <span className="flex items-center gap-1">
                <Kbd>
                  <Kbd.Content>↑</Kbd.Content>
                </Kbd>
                <Kbd>
                  <Kbd.Content>↓</Kbd.Content>
                </Kbd>
                navigate
              </span>
              <span className="flex items-center gap-1">
                <Kbd>
                  <Kbd.Content>Enter</Kbd.Content>
                </Kbd>
                open
              </span>
              <span className="flex items-center gap-1">
                <Kbd>
                  <Kbd.Content>Esc</Kbd.Content>
                </Kbd>
                close
              </span>
            </div>
          </div>
          </MotionConfig>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

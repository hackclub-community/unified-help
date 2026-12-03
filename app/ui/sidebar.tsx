"use client";

import {
  Avatar,
  Button,
  Chip,
  ListBox,
  Select,
  SearchField,
} from "@heroui/react";
import useSWR from "swr";
import { Program } from "@/generated/prisma/client";
import { fetcher } from "@/app/lib/swr";
import {
  ArrowLeftIcon,
  InboxIcon,
  LayoutDashboardIcon,
  PodiumIcon,
  SettingsIcon,
  UsersRoundIcon,
} from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useRef } from "react";
import { useResizableWidth } from "@/app/lib/use-resizable-width";

export default function Sidebar({
  programId,
  programName = "Program",
}: {
  programId?: string;
  programName?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: programs } = useSWR<Program[]>("/api/programs/list", fetcher);
  const asideRef = useRef<HTMLElement>(null);
  const { width, handleProps } = useResizableWidth({
    storageKey: "dashboard-sidebar-width",
    min: 180,
    max: 400,
    panelRef: asideRef,
  });
  const inboxHref = `/dashboard/programs/${programId}`;

  const navItems = [
    {
      label: "Dashboard",
      href: `/dashboard/programs/${programId}`,
      icon: <LayoutDashboardIcon size={16} />,
    },
    {
      label: "Inbox",
      href: `/dashboard/programs/${programId}/ticket`,
      icon: <InboxIcon size={16} />,
      count: 3,
    },
    {
      label: "People",
      href: `/dashboard/programs/${programId}/people`,
      icon: <UsersRoundIcon size={16} />,
      count: 18,
      programOnly: true,
    },
    {
      label: "Leaderboard",
      href: `/dashboard/programs/${programId}/leaderboard`,
      icon: <PodiumIcon size={16} />,
    },
    {
      label: "Settings",
      href: `/dashboard/programs/${programId}/settings`,
      icon: <SettingsIcon size={16} />,
      programOnly: true,
    },
  ].filter((item) => !item.programOnly || programId);

  return (
    <>
      <aside
        ref={asideRef}
        style={width === null ? undefined : { width }}
        className="flex w-58.75 shrink-0 min-h-0 flex-col justify-between gap-2 p-2 bg-background"
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-1">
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
            <Select
              aria-label="Select program"
              className="min-w-0 flex-1"
              selectedKey={programId ?? "all"}
              onSelectionChange={(key) => {
                if (key === "all") router.push("/dashboard");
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
                          {p.logo && <Avatar.Image src={p.logo} alt={p.name} />}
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
          </div>

          <SearchField name="sidebar-search" fullWidth aria-label="Search">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="Search across Hack Club" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>

          <nav className="flex flex-col gap-2.5">
            {navItems.map((item) => {
              const isActive =
                item.href === inboxHref
                  ? pathname === inboxHref
                  : pathname.startsWith(item.href);
              return (
                <Button
                  key={item.label}
                  fullWidth
                  variant={isActive ? "primary" : "ghost"}
                  className={`justify-start px-4 font-medium ${isActive ? "rounded-lg" : "rounded-3xl text-muted"}`}
                  onPress={() => router.push(item.href)}
                >
                  {item.icon}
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
          className="h-16 justify-start rounded-3xl px-4"
        >
          <Avatar size="sm" className="size-6">
            <Avatar.Fallback>N</Avatar.Fallback>
          </Avatar>
          <div className="flex flex-col gap-0.5 text-left font-medium">
            <p>normalperson543</p>
            <p className="text-muted">Admin account</p>
          </div>
          <Chip color="danger" size="sm" variant="primary" className="ml-auto">
            1
          </Chip>
        </Button>
      </aside>
      <div
        {...handleProps}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize dashboard sidebar"
        tabIndex={0}
        className="w-1.5 shrink-0 self-stretch cursor-col-resize touch-none rounded-full transition-colors hover:bg-accent-soft-hover focus-visible:bg-accent-soft-hover focus-visible:outline-none"
      />
    </>
  );
}

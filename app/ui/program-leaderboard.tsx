"use client";
import useSWR from "swr";
import {
  Alert,
  DateField,
  DateRangePicker,
  Label,
  Pagination,
  RangeCalendar,
  Skeleton,
  SortDescriptor,
} from "@heroui/react";
import UsersTable from "./users-table";
import { SlackUserApiResponse } from "../lib/types";
import { fetcher } from "../lib/swr";
import { useState } from "react";
import { useDebounce } from "use-debounce";
import { ITEMS_PER_PAGE } from "../lib/constants";
import { PodiumIcon } from "lucide-react";
import { DateValue, getLocalTimeZone, today } from "@internationalized/date";

export default function ProgramLeaderboard({
  programId,
}: {
  programId: string;
}) {
  const isAll = programId === "all";
  const [usersPage, setUsersPage] = useState(1);
  const [userSortDescriptor, setUserSortDescriptor] = useState<SortDescriptor>({
    column: "assignedTickets",
    direction: "descending",
  });
  const [usersSortDebounced] = useDebounce(userSortDescriptor, 500);
  const usersOrder = `${usersSortDebounced.column}.${
    usersSortDebounced.direction === "ascending" ? "asc" : "desc"
  }`;

  const [dateRange, setDateRange] = useState<{
    start: DateValue;
    end: DateValue;
  } | null>({
    start: today(getLocalTimeZone()).subtract({ days: 1 }),
    end: today(getLocalTimeZone()),
  });
  const startDate = dateRange?.start ?? null;
  const endDate = dateRange?.end ?? null;

  // Claude helped fix a bug in the following fStartDate and fEndDate lines
  // Start at midnight of the selected start day, end at the last millisecond of
  // the selected end day so the full end day is included (API filters with lte).
  const fStartDate = startDate?.toDate(getLocalTimeZone()).getTime();
  const fEndDate = endDate
    ? endDate.add({ days: 1 }).toDate(getLocalTimeZone()).getTime() - 1
    : undefined;

  const {
    data: users,
    error: usersError,
    isLoading: usersIsLoading,
  } = useSWR<SlackUserApiResponse>(
    isAll
      ? `/api/users/?order=${usersOrder}&page=${usersPage}`
      : `/api/programs/${programId}/leaderboard/?oldest=${fStartDate}&newest=${fEndDate}&order=${usersOrder}&page=${usersPage}`,
    fetcher,
    { keepPreviousData: true },
  );

  let totalUsersPages = 1;

  if (users?.total) {
    totalUsersPages = Math.ceil(users.total / ITEMS_PER_PAGE);
  }
  const getUserPageNumbers = () => {
    // from heroui docs
    const pages: (number | "ellipsis")[] = [];
    pages.push(1);
    if (usersPage > 3) {
      pages.push("ellipsis");
    }
    const start = Math.max(2, usersPage - 1);
    const end = Math.min(totalUsersPages - 1, usersPage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (usersPage < totalUsersPages - 2) {
      pages.push("ellipsis");
    }
    if (totalUsersPages > 1) {
      pages.push(totalUsersPages);
    }
    return pages;
  };
  const startUserItem = (usersPage - 1) * ITEMS_PER_PAGE + 1;
  const endUserItem = Math.min(usersPage * ITEMS_PER_PAGE, users?.total ?? 0);

  function handleSetUserSortDescriptor(newSortDescriptor: SortDescriptor) {
    setUserSortDescriptor(newSortDescriptor);
    setUsersPage(1);
  }

  if (!users && !usersError) {
    return <ProgramLeaderboardSkeleton isAll={isAll} />;
  }

  return (
    <div className="flex flex-col gap-6 flex-1 min-h-0 overflow-y-auto">
      <div className="flex flex-wrap justify-between gap-4 items-center p-4 sticky top-0 bg-background z-50">
        <div className="flex gap-4 items-center">
          <PodiumIcon width={32} />
          <p className="font-bold text-2xl">
            {isAll ? "All programs leaderboard" : "Leaderboard"}
          </p>
        </div>
        {!isAll && (
          <DateRangePicker
            value={dateRange}
            onChange={(range) => {
              setDateRange(range);
              setUsersPage(1);
            }}
            aria-label="Date range"
          >
            <Label>Date range</Label>
            <DateField.Group variant="secondary">
              <DateField.InputContainer>
                <DateField.Input slot="start">
                  {(segment) => <DateField.Segment segment={segment} />}
                </DateField.Input>
                <DateRangePicker.RangeSeparator />
                <DateField.Input slot="end">
                  {(segment) => <DateField.Segment segment={segment} />}
                </DateField.Input>
              </DateField.InputContainer>
              <DateField.Suffix>
                <DateRangePicker.Trigger>
                  <DateRangePicker.TriggerIndicator />
                </DateRangePicker.Trigger>
              </DateField.Suffix>
            </DateField.Group>
            <DateRangePicker.Popover>
              <RangeCalendar aria-label="Date range">
                <RangeCalendar.Header>
                  <RangeCalendar.Heading />
                  <div className="flex items-center gap-1">
                    <RangeCalendar.NavButton slot="previous" />
                    <RangeCalendar.NavButton slot="next" />
                  </div>
                </RangeCalendar.Header>
                <RangeCalendar.Grid>
                  <RangeCalendar.GridHeader>
                    {(day) => (
                      <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>
                    )}
                  </RangeCalendar.GridHeader>
                  <RangeCalendar.GridBody>
                    {(date) => <RangeCalendar.Cell date={date} />}
                  </RangeCalendar.GridBody>
                </RangeCalendar.Grid>
              </RangeCalendar>
            </DateRangePicker.Popover>
          </DateRangePicker>
        )}
      </div>
      <div className="p-4">
        {users && (
          <Pagination className="w-full">
            {" "}
            {/* from heroUI docs */}
            <Pagination.Summary>
              Showing {startUserItem}-{endUserItem} of {users.total ?? 0}{" "}
              results
            </Pagination.Summary>
            <Pagination.Content>
              <Pagination.Item>
                <Pagination.Previous
                  isDisabled={usersPage === 1}
                  onPress={() => setUsersPage((p) => p - 1)}
                >
                  <Pagination.PreviousIcon />
                  <span>Previous</span>
                </Pagination.Previous>
              </Pagination.Item>
              {getUserPageNumbers().map((p, i) =>
                p === "ellipsis" ? (
                  <Pagination.Item key={`ellipsis-${i}`}>
                    <Pagination.Ellipsis />
                  </Pagination.Item>
                ) : (
                  <Pagination.Item key={p}>
                    <Pagination.Link
                      isActive={p === usersPage}
                      onPress={() => setUsersPage(p)}
                    >
                      {p}
                    </Pagination.Link>
                  </Pagination.Item>
                ),
              )}
              <Pagination.Item>
                <Pagination.Next
                  isDisabled={usersPage === totalUsersPages}
                  onPress={() => setUsersPage((p) => p + 1)}
                >
                  <span>Next</span>
                  <Pagination.NextIcon />
                </Pagination.Next>
              </Pagination.Item>
            </Pagination.Content>
          </Pagination>
        )}
        {usersError && (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>
                There was a problem fetching this program&apos;s leaderboard
              </Alert.Title>
              <Alert.Description>
                Please try again by refreshing.
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        {usersIsLoading ? (
          <LeaderboardTableSkeleton />
        ) : (
          users && (
            <UsersTable
              users={users.users}
              programId={isAll ? undefined : programId}
              sortDescriptor={userSortDescriptor}
              setSortDescriptor={handleSetUserSortDescriptor}
              height={120}
              rankStart={startUserItem}
            />
          )
        )}
      </div>
    </div>
  );
}

export function ProgramLeaderboardSkeleton({
  isAll = false,
}: {
  isAll?: boolean;
}) {
  return (
    <div className="flex flex-col gap-6 px-4 py-4 flex-1 min-h-0 overflow-y-auto">
      <div className="flex justify-between gap-4 items-center">
        <div className="flex gap-4 items-center">
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="h-7 w-56 rounded-md" />
        </div>
        {!isAll && <Skeleton className="h-14 w-72 rounded-md" />}
      </div>
      <div className="flex justify-between gap-4 items-center">
        <Skeleton className="h-4 w-48 rounded-md" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-20 rounded-md" />
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="size-8 rounded-md" />
          <Skeleton className="h-8 w-20 rounded-md" />
        </div>
      </div>
      <LeaderboardTableSkeleton />
    </div>
  );
}

export function LeaderboardTableSkeleton() {
  return (
    <div className="flex flex-col gap-4 overflow-x-auto">
      <div className="grid min-w-[40rem] grid-cols-[3rem_1fr_8rem_7rem_7rem_7rem] gap-4 items-center">
        <Skeleton className="h-4 w-10 rounded-md" />
        <Skeleton className="h-4 w-24 rounded-md" />
        <Skeleton className="h-4 w-16 rounded-md" />
        <Skeleton className="h-4 w-16 rounded-md" />
        <Skeleton className="h-4 w-16 rounded-md" />
        <Skeleton className="h-4 w-16 rounded-md" />
      </div>
      {Array.from({ length: 8 }).map((_, i) => (
        <div
          key={i}
          className="grid min-w-[40rem] grid-cols-[3rem_1fr_8rem_7rem_7rem_7rem] gap-4 items-center"
        >
          <Skeleton className="h-4 w-6 rounded-md" />
          <div className="flex items-center gap-3">
            <Skeleton className="size-8 rounded-full shrink-0" />
            <Skeleton className="h-4 w-32 rounded-md" />
          </div>
          <Skeleton className="h-4 w-20 rounded-md" />
          <Skeleton className="h-4 w-8 rounded-md" />
          <Skeleton className="h-4 w-8 rounded-md" />
          <Skeleton className="h-4 w-8 rounded-md" />
        </div>
      ))}
    </div>
  );
}

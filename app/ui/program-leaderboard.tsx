'use client'
import useSWR from "swr";
import { SlackUserWithStats } from "../lib/types";
import { fetcher } from "../lib/swr";
import { Alert, Card, DateField, DateRangePicker, Label, RangeCalendar, Skeleton } from "@heroui/react";
import UsersTable from "./users-table";
import { useParams } from "next/navigation";
import { useState } from "react";
import { PodiumIcon } from "lucide-react";
import { DateValue, getLocalTimeZone, today } from "@internationalized/date";

export default function ProgramLeaderboard() {
  const { programId } = useParams<{ programId: string }>();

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
    data: lb,
    error: lbError,
    isLoading: lbIsLoading,
  } = useSWR<SlackUserWithStats[]>(
    programId &&
      `/api/programs/${programId}/leaderboard/?oldest=${fStartDate}&newest=${fEndDate}`,
    fetcher,
  );
  return (
    <div className="flex gap-2 flex-col px-4 py-2">
      <div className="flex justify-between">
        <div className="flex gap-4 items-center">
          <PodiumIcon width={32} />
          <p className="font-bold text-2xl">Leaderboard</p>
        </div>
        <DateRangePicker
          value={dateRange}
          onChange={setDateRange}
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
      </div>
      {lbError && (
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
      {lbIsLoading && ([0, 1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-10 w-full rounded-md" />
      )))}
      {lb && !lbIsLoading && lb.length > 0 && (
        <UsersTable
          users={lb.sort(
            (a, b) => b._count.assignedTickets - a._count.assignedTickets,
          )}
          programId={programId}
        />
      )}
    </div>
  )
}
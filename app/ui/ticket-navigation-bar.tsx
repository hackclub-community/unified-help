"use client";

import { Button, Description, Kbd, Popover, Switch } from "@heroui/react";
import { ChevronLeftIcon, ChevronRightIcon, SettingsIcon } from "lucide-react";

export default function TicketNavigationBar({
  position,
  total,
  canPrev,
  canNext,
  onPrev,
  onNext,
  autoAdvance,
  onAutoAdvanceChange,
}: {
  // 1-based position in the sidebar list, or null if the ticket isn't in it
  position: number | null;
  total: number;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  autoAdvance: boolean;
  onAutoAdvanceChange: (value: boolean) => void;
}) {
  const label =
    position !== null
      ? `Ticket ${position} of ${total}`
      : total > 0
        ? `${total} tickets`
        : "Ticket list unavailable";

  return (
    <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 border-b">
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          onPress={onPrev}
          isDisabled={!canPrev}
          aria-keyshortcuts="K"
        >
          <ChevronLeftIcon />
          Previous
          <Kbd>
            <Kbd.Content>K</Kbd.Content>
          </Kbd>
        </Button>
      </div>

      <p className="text-sm font-medium tabular-nums text-muted">{label}</p>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          onPress={onNext}
          isDisabled={!canNext}
          aria-keyshortcuts="J"
        >
          Next
          <Kbd>
            <Kbd.Content>J</Kbd.Content>
          </Kbd>
          <ChevronRightIcon />
        </Button>

        <Popover>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Navigation settings"
          >
            <SettingsIcon />
          </Button>
          <Popover.Content className="max-w-72">
            <Popover.Dialog>
              <Popover.Heading>Navigation settings</Popover.Heading>
              <div className="mt-3 flex flex-col gap-3">
                <Switch isSelected={autoAdvance} onChange={onAutoAdvanceChange}>
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    Auto-advance
                  </Switch.Content>
                  <Description>
                    Opens the next ticket after you post a public reply or
                    resolve a ticket.
                  </Description>
                </Switch>
              </div>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      </div>
    </div>
  );
}

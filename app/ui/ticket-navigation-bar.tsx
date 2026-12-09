"use client";

import { Button, Description, Kbd, Popover, Switch } from "@heroui/react";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SettingsIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";

export default function TicketNavigationBar({
  position,
  total,
  canPrev,
  canNext,
  onPrev,
  onNext,
  autoAdvance,
  onAutoAdvanceChange,
  backHref,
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
  // where the mobile back button goes when there's no history to return to
  backHref: string;
}) {
  const router = useRouter();
  const label =
    position !== null
      ? `Ticket ${position} of ${total}`
      : total > 0
        ? `${total} tickets`
        : "Ticket list unavailable";

  function handleBack() {
    if (window.history.length > 1) router.back();
    else router.push(backHref);
  }

  return (
    <div className="shrink-0 flex items-center justify-between gap-2 px-2 sm:px-4 py-2 border-b">
      <div className="flex items-center gap-2">
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="md:hidden"
          aria-label="Back to tickets"
          onPress={handleBack}
        >
          <ArrowLeftIcon />
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onPress={onPrev}
          isDisabled={!canPrev}
          aria-keyshortcuts="K"
          aria-label="Previous ticket"
          className="max-sm:px-2"
        >
          <ChevronLeftIcon />
          <span className="max-sm:hidden">Previous</span>
          <Kbd className="max-sm:hidden">
            <Kbd.Content>K</Kbd.Content>
          </Kbd>
        </Button>
      </div>

      <p className="min-w-0 truncate text-sm font-medium tabular-nums text-muted">
        {label}
      </p>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          onPress={onNext}
          isDisabled={!canNext}
          aria-keyshortcuts="J"
          aria-label="Next ticket"
          className="max-sm:px-2"
        >
          <span className="max-sm:hidden">Next</span>
          <Kbd className="max-sm:hidden">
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

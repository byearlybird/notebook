import { CaretDownIcon, PushPinIcon } from "@phosphor-icons/react";
import { Button, Drawer, DrawerPopup, DrawerTitle } from "@studio/ui";
import { formatMonthYear } from "@studio/utils";
import { useState } from "react";
import type { EntryNode } from "../entries/entry-model.ts";
import { MonthCalendar } from "./month-calendar.tsx";
import { PageTopBar } from "../layout/page-top-bar.tsx";
import { PinnedEntries } from "./pinned-entries.tsx";

type OpenSheet = "none" | "calendar" | "pinned";

/**
 * Home's top bar on a narrow screen, for what its sidebar holds on a wide one:
 * the month opens the calendar, and the pinned entries sit behind their own
 * button, each in a sheet.
 */
export function MobileTopBar({
  selectedDate,
  today,
  pinnedNodes,
  onSelectDate,
}: {
  selectedDate: Date;
  today: Date;
  pinnedNodes: EntryNode[];
  onSelectDate: (date: Date) => void;
}) {
  const [openSheet, setOpenSheet] = useState<OpenSheet>("none");

  return (
    <PageTopBar
      title={
        <button
          type="button"
          aria-haspopup="dialog"
          className="flex h-10 items-center gap-2 rounded-control px-2 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none [&>svg]:size-4 [&>svg]:text-text-muted"
          onClick={() => setOpenSheet("calendar")}
        >
          {formatMonthYear(selectedDate)}
          <CaretDownIcon aria-hidden="true" />
        </button>
      }
      actions={
        <>
          <Button
            intent="ghost"
            size={pinnedNodes.length > 0 ? "sm" : "icon"}
            className={pinnedNodes.length > 0 ? "h-10 px-3" : undefined}
            aria-label={`Pinned: ${pinnedNodes.length}`}
            aria-haspopup="dialog"
            onClick={() => setOpenSheet("pinned")}
          >
            <PushPinIcon aria-hidden="true" />
            {pinnedNodes.length > 0 && (
              <span className="text-text-muted tabular-nums">{pinnedNodes.length}</span>
            )}
          </Button>

          <Drawer
            side="bottom"
            open={openSheet === "calendar"}
            onOpenChange={(open) => setOpenSheet(open ? "calendar" : "none")}
          >
            <DrawerPopup>
              <DrawerTitle className="sr-only">Choose a date</DrawerTitle>
              <MonthCalendar
                selectedDate={selectedDate}
                today={today}
                onSelectDate={(date) => {
                  setOpenSheet("none");
                  onSelectDate(date);
                }}
              />
            </DrawerPopup>
          </Drawer>
          <Drawer
            side="bottom"
            open={openSheet === "pinned"}
            onOpenChange={(open) => setOpenSheet(open ? "pinned" : "none")}
          >
            {/* The bottom padding keeps the last row clear of the touch entry toolbar. */}
            <DrawerPopup className="pb-24">
              <DrawerTitle className="sr-only">Pinned</DrawerTitle>
              <PinnedEntries nodes={pinnedNodes} today={today} />
            </DrawerPopup>
          </Drawer>
        </>
      }
    />
  );
}

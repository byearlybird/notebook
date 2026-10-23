import {
  Dialog,
  DialogPopup,
  DialogTitle,
  Drawer,
  DrawerPopup,
  DrawerTitle,
  useIsDesktop,
} from "@studio/ui";
import { localDayFromKey } from "@studio/utils";
import { useState } from "react";
import { MonthCalendar } from "../home/month-calendar.tsx";
import type { DatePick } from "./use-entry-editor.ts";

/**
 * The month calendar, for choosing the day an entry moves to: a dialog on a
 * wide screen, a bottom sheet on a narrow one, as Home's own calendar is.
 */
export function MoveToDatePicker({ datePick, today }: { datePick: DatePick | null; today: Date }) {
  const isDesktop = useIsDesktop();
  // Kept after the pick ends, so the calendar doesn't empty out as the picker animates closed.
  const [shownDayKey, setShownDayKey] = useState<string | null>(null);
  if (datePick && datePick.dayKey !== shownDayKey) setShownDayKey(datePick.dayKey);

  const open = datePick !== null;
  const onOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) datePick?.cancel();
  };
  const calendar = shownDayKey ? (
    <MonthCalendar
      selectedDate={localDayFromKey(shownDayKey)}
      today={today}
      onSelectDate={(date) => datePick?.moveTo(date)}
    />
  ) : null;

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogPopup>
          <DialogTitle>Move to date</DialogTitle>
          {calendar}
        </DialogPopup>
      </Dialog>
    );
  }
  return (
    <Drawer side="bottom" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup>
        <DrawerTitle>Move to date</DrawerTitle>
        {calendar}
      </DrawerPopup>
    </Drawer>
  );
}

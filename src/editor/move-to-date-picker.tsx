import { Dialog, DialogPopup, DialogTitle, Sheet, SheetPopup, useIsDesktop } from "@byearlybird/ui";
import { useLastRead } from "../shared/use-last-read";
import { localDayFromKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import { MonthCalendar } from "../shared/month-calendar";
import { SheetTop } from "../shared/sheet-top";

export type DatePick = {
  dayKey: DayKey;
  moveTo: (date: Date) => void;
  cancel: () => void;
};

export function MoveToDatePicker({ datePick, today }: { datePick: DatePick | null; today: Date }) {
  const isDesktop = useIsDesktop();
  // Kept after the pick ends, so the calendar doesn't empty out as the picker animates closed.
  const shownDayKey = useLastRead(datePick?.dayKey);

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
    <Sheet side="bottom" open={open} onOpenChange={onOpenChange}>
      <SheetPopup>
        <SheetTop title="Move to date" />
        {calendar}
      </SheetPopup>
    </Sheet>
  );
}

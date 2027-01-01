import { Button } from "@byearlybird/ui";
import { Fragment, memo, useLayoutEffect, useRef } from "react";
import type { MouseEvent, Ref } from "react";
import { localDayKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import { ScrollPane } from "../shared/scroll-pane";
import { DayEventsButton } from "../calendar/calendar-events";
import { DayHeader } from "./day-header";
import { EntryArea } from "../editor/entry-area";
import type { EntryDay } from "../libs/entries/entry-model";
import type { EntryEditor } from "../editor/use-entry-editor";
import { HabitIcon } from "../habits/habit-icon";
import type { HabitLane } from "../libs/habits/habit-lanes";
import type { DayHabit } from "../libs/habits/habit-queries";
import type { HabitID } from "../libs/habits/habit-schema";
import { RecapSlot } from "../recaps/recap-slot";
import type { Recap } from "../libs/recaps/recap-schema";
import { canRecap } from "../libs/recaps/recap-week";

const NO_HABITS: DayHabit[] = [];

const EXTEND_THRESHOLD_PX = 600;

export function DaysView({
  days,
  today,
  habitsByDay,
  lanesByWeek,
  recapsByWeek,
  editor,
  onToggleHabit,
  scrollRequest,
  scrollTarget,
  onVisibleDateChange,
  onExtendPast,
  onExtendFuture,
}: {
  days: EntryDay[];
  today: Date;
  habitsByDay: Map<DayKey, DayHabit[]>;
  lanesByWeek: Map<DayKey, HabitLane[]>;
  recapsByWeek: Map<DayKey, Recap>;
  editor: EntryEditor;
  onToggleHabit: (id: HabitID, dayKey: DayKey) => void;
  scrollRequest: number;
  scrollTarget: Date;
  onVisibleDateChange: (date: Date) => void;
  onExtendPast: () => void;
  onExtendFuture: () => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLElement>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const anchorRef = useRef<ScrollAnchor | null>(null);
  const targetKey = localDayKey(scrollTarget);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const target = targetRef.current;
    if (!scroller || !target) return;

    scroller.scrollTop += paneTop(scroller, target);
    anchorRef.current = anchorAt(scroller);
  }, [scrollRequest, targetKey]);

  // Stands in for the browser's scroll anchoring, which Safari lacks. It runs on
  // every render because entries, habits and recaps each land in one of their own.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const anchor = anchorRef.current;
    if (!scroller || !anchor) return;
    const pane = scroller.querySelector<HTMLElement>(`[data-day-key="${anchor.dayKey}"]`);
    const shiftPx = pane ? paneTop(scroller, pane) - anchor.topPx : 0;
    if (Math.abs(shiftPx) >= 1) scroller.scrollTop += shiftPx;
    anchorRef.current = anchorAt(scroller);
  });

  const followScroll = () => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      const scroller = scrollerRef.current;
      if (!scroller) return;

      const anchor = anchorAt(scroller);
      const visibleDate = days.find((day) => day.key === anchor?.dayKey)?.date;
      if (visibleDate) onVisibleDateChange(visibleDate);
      anchorRef.current = anchor;
      extendNearEdges(scroller);
    });
  };

  const extendNearEdges = (scroller: HTMLDivElement) => {
    if (scroller.scrollTop < EXTEND_THRESHOLD_PX) {
      onExtendPast();
      return;
    }

    const distanceToEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (distanceToEnd < EXTEND_THRESHOLD_PX) onExtendFuture();
  };

  return (
    <ScrollPane
      ref={scrollerRef}
      // The days read as one page, so the caret and a selection of rows step from one to the next.
      data-entry-page
      className="[overflow-anchor:none]"
      onScroll={followScroll}
    >
      {days.map((day, index) => (
        <Fragment key={day.key}>
          <DayPane
            sectionRef={day.key === targetKey ? targetRef : undefined}
            day={day}
            habits={habitsByDay.get(day.key) ?? NO_HABITS}
            editor={editor}
            onToggleHabit={onToggleHabit}
          />
          {day.date.getDay() === 0 ? (
            <WeekRecap
              // The window holds whole weeks from a Monday, so a Sunday ends seven days.
              days={days.slice(Math.max(0, index - 6), index + 1)}
              lanesByWeek={lanesByWeek}
              recapsByWeek={recapsByWeek}
              today={today}
            />
          ) : null}
        </Fragment>
      ))}
    </ScrollPane>
  );
}

type ScrollAnchor = { readonly dayKey: string; readonly topPx: number };

function paneTop(scroller: HTMLElement, pane: HTMLElement): number {
  return pane.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

function anchorAt(scroller: HTMLElement): ScrollAnchor | null {
  for (const pane of scroller.querySelectorAll<HTMLElement>("[data-day-pane]")) {
    const topPx = paneTop(scroller, pane);
    if (topPx + pane.offsetHeight < 1 || pane.dataset.dayKey === undefined) continue;
    return { dayKey: pane.dataset.dayKey, topPx };
  }
  return null;
}

function WeekRecap({
  days,
  lanesByWeek,
  recapsByWeek,
  today,
}: {
  days: EntryDay[];
  lanesByWeek: Map<DayKey, HabitLane[]>;
  recapsByWeek: Map<DayKey, Recap>;
  today: Date;
}) {
  const weekStart = days[0]?.date;
  if (!weekStart) return null;
  const weekKey = localDayKey(weekStart);
  const recap = recapsByWeek.get(weekKey);
  const lanes = lanesByWeek.get(weekKey) ?? [];
  if (!recap && !canRecap(weekStart, today, days, lanes)) return null;
  // Last in the scroller after the final Sunday, it takes over the room that
  // lets the last day scroll to the top.
  return (
    <div className="w-full pb-10 last:min-h-full">
      <RecapSlot weekStart={weekStart} days={days} lanes={lanes} recap={recap} today={today} />
    </div>
  );
}

/** The day's own space, or its list's between and below the rows. */
function isBlankSpace({ target, currentTarget }: MouseEvent<HTMLElement>): boolean {
  if (target === currentTarget) return true;
  return target instanceof HTMLUListElement && target.hasAttribute("data-day-key");
}

// Memoized because Home re-renders as the reader scrolls; its props must stay stable.
const DayPane = memo(function DayPane({
  sectionRef,
  day,
  habits,
  editor,
  onToggleHabit,
}: {
  sectionRef?: Ref<HTMLElement>;
  day: EntryDay;
  habits: DayHabit[];
  editor: EntryEditor;
  onToggleHabit: (id: HabitID, dayKey: DayKey) => void;
}) {
  // A drag from one row to another ends in a click on the day around them, so the press has to
  // have started on blank space too.
  const pressedBlankRef = useRef(false);
  const addOnBlankTap = (event: MouseEvent<HTMLElement>) => {
    if (!pressedBlankRef.current || !isBlankSpace(event)) return;
    editor.dispatch({ kind: "pressBlank", date: day.date });
  };

  return (
    // Keyboard users add from the placeholder or with Enter on a row; this is a pointer shortcut.
    <section
      ref={sectionRef}
      data-day-key={day.key}
      data-day-pane
      onPointerDown={(event) => {
        pressedBlankRef.current = isBlankSpace(event);
      }}
      onMouseDown={(event) => {
        const wouldCloseRow = isBlankSpace(event) && editor.state.get().mode === "editing";
        // Closing a blank row deletes it, before the click can tell that it was open.
        if (wouldCloseRow) event.preventDefault();
      }}
      onClick={addOnBlankTap}
      // Spacing sits below the entries, never above the header: a jump puts the
      // pane's top edge at the scroller's, where the header sticks.
      className="min-h-64 w-full px-4 pb-10 last:min-h-full lg:px-6"
    >
      <DayHeader
        date={day.date}
        action={
          // The margin centers the last icon over the pins below.
          <span className="-mr-1.5 flex items-center gap-0.5 pointer-coarse:-mr-2">
            {habits.map(({ habit, done }) => (
              <Button
                key={habit.id}
                intent="ghost"
                size="icon-sm"
                aria-label={habit.name}
                aria-pressed={done}
                // No 44px touch area: it would cover the button beside it.
                className="pointer-coarse:before:content-none"
                onClick={() => onToggleHabit(habit.id, day.key)}
              >
                <HabitIcon icon={habit.icon} done={done} />
              </Button>
            ))}
          </span>
        }
      />
      <DayEventsButton
        date={day.date}
        onAddToNotes={(title) => editor.dispatch({ kind: "addEventNote", date: day.date, title })}
      />
      <EntryArea dayKey={day.key} nodes={day.entries} editor={editor} />
    </section>
  );
});

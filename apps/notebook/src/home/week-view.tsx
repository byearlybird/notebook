import { Button } from "@byearlybird/ui";
import { localDayKey, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { Fragment, memo, useEffect, useLayoutEffect, useRef } from "react";
import type { MouseEvent, Ref } from "react";
import { ScrollPane } from "../shared/scroll-pane";
import { DayEventsButton } from "../calendar/calendar-events";
import { DayHeader } from "./day-header";
import { EntryArea } from "../editor/entry-area";
import type { EntryDay } from "../entries/entry-model";
import type { Entry } from "../entries/entry-schema";
import type { EntryEditor } from "../editor/use-entry-editor";
import { HabitIcon } from "../habits/habit-icon";
import type { HabitLane } from "../habits/habit-lanes";
import type { DayHabit } from "../habits/habit-queries";
import type { HabitID } from "../habits/habit-schema";
import { RecapSlot } from "../recaps/recap-slot";
import type { Recap } from "../recaps/recap-schema";
import { canRecap } from "../recaps/recap-week";

const NO_HABITS: DayHabit[] = [];

const EXTEND_THRESHOLD_PX = 600;

export function WeekView({
  days,
  today,
  habitsByDay,
  lanesByWeek,
  recapsByWeek,
  editor,
  onPickDate,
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
  onPickDate: (entry: Entry) => void;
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
  const prependRequestedRef = useRef(false);
  const appendRequestedRef = useRef(false);
  const targetKey = localDayKey(scrollTarget);
  const firstKey = days.at(0)?.key;
  const lastKey = days.at(-1)?.key;

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const target = targetRef.current;
    if (!scroller || !target) return;

    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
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

  useLayoutEffect(() => {
    prependRequestedRef.current = false;
  }, [firstKey]);

  useLayoutEffect(() => {
    appendRequestedRef.current = false;
  }, [lastKey]);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) window.cancelAnimationFrame(scrollFrameRef.current);
    },
    [],
  );

  const followScroll = () => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      const scroller = scrollerRef.current;
      if (!scroller) return;

      const anchor = anchorAt(scroller);
      const dayKey = parseDayKey(anchor?.dayKey, "day key");
      const visibleDate = dayKey.ok
        ? days.find((day) => day.key === dayKey.value)?.date
        : undefined;
      if (visibleDate) onVisibleDateChange(visibleDate);
      anchorRef.current = anchor;
      extendNearEdges(scroller);
    });
  };

  const extendNearEdges = (scroller: HTMLDivElement) => {
    if (scroller.scrollTop < EXTEND_THRESHOLD_PX) {
      if (prependRequestedRef.current) return;
      prependRequestedRef.current = true;
      onExtendPast();
      return;
    }

    const distanceToEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (distanceToEnd >= EXTEND_THRESHOLD_PX || appendRequestedRef.current) return;
    appendRequestedRef.current = true;
    onExtendFuture();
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
            onPickDate={onPickDate}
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
    <div className="w-full px-4 pb-10 last:min-h-full lg:px-6">
      <RecapSlot weekStart={weekStart} days={days} lanes={lanes} recap={recap} today={today} />
    </div>
  );
}

// Memoized because Home re-renders as the reader scrolls; its props must stay stable.
const DayPane = memo(function DayPane({
  sectionRef,
  day,
  habits,
  editor,
  onPickDate,
  onToggleHabit,
}: {
  sectionRef?: Ref<HTMLElement>;
  day: EntryDay;
  habits: DayHabit[];
  editor: EntryEditor;
  onPickDate: (entry: Entry) => void;
  onToggleHabit: (id: HabitID, dayKey: DayKey) => void;
}) {
  const addOnBlankTap = (event: MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (target !== event.currentTarget && !(target instanceof HTMLUListElement)) return;
    if (target instanceof HTMLUListElement && !target.hasAttribute("data-entry-root")) return;
    editor.dispatch({
      kind: "add",
      date: day.date,
      parentId: null,
      entryKind: "note",
      position: { kind: "end" },
    });
  };

  return (
    // Keyboard users add from the placeholder or with Enter on a row; this is a pointer shortcut.
    <section
      ref={sectionRef}
      data-day-key={day.key}
      data-day-pane
      onClick={addOnBlankTap}
      // Spacing sits below the entries, never above the header: a jump puts the
      // pane's top edge at the scroller's, where the header sticks.
      className="min-h-64 w-full px-4 pb-10 last:min-h-full lg:px-6"
    >
      <DayHeader
        date={day.date}
        action={
          <span className="flex items-center gap-0.5">
            {habits.map(({ habit, done }) => (
              <Button
                key={habit.id}
                intent="ghost"
                size="icon-sm"
                aria-label={habit.name}
                aria-pressed={done}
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
      <EntryArea dayKey={day.key} nodes={day.entries} editor={editor} onPickDate={onPickDate} />
    </section>
  );
});

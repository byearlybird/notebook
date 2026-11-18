import { Button, ScrollArea, ScrollAreaViewport } from "@studio/ui";
import { localDayKey, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { Fragment, memo, useEffect, useLayoutEffect, useRef } from "react";
import type { MouseEvent, Ref } from "react";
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

// A stable array for a day with no habits, so that day isn't re-rendered for it.
const NO_HABITS: DayHabit[] = [];

/** How close to an edge the reader gets before the next weeks are added. */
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
  /** Each week's habit lanes, keyed by its Monday. */
  lanesByWeek: Map<DayKey, HabitLane[]>;
  /** Each week's recap, keyed by its Monday. */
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
  // Latches so one request is not repeated on every frame until it lands.
  const prependRequestedRef = useRef(false);
  const appendRequestedRef = useRef(false);
  const targetKey = localDayKey(scrollTarget);
  const firstKey = days.at(0)?.key;
  const lastKey = days.at(-1)?.key;

  // Position a calendar target before paint so navigation never flashes the
  // start of its three-week window first.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const target = targetRef.current;
    if (!scroller || !target) return;

    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    // The target is what the reader asked for, so it is what stays put next.
    anchorRef.current = anchorAt(scroller);
  }, [scrollRequest, targetKey]);

  // The browser's own scroll anchoring is off (Safari has none), so this keeps
  // the day at the top of the view where it was across every render. Days
  // render empty until their entries, habits and recaps are read, and each read
  // lands in a render of its own, so content above the reader grows after the
  // render that added the days: correcting only that first render, by the
  // height it added, left later reads to push the reader weeks back.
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

      // The anchor is the day whose header is stuck at the top, so the calendar names that day.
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
    // The edited row's toolbar centres under this column (`EntryToolbar`).
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg [anchor-name:--notes-column] max-lg:order-last lg:h-full">
      {/* The scroller starts below this band rather than at the window top, so
          a stuck day header lands on the same line as the sidebar headings.
          Padding on the scroller could not do it: padding-top is inside the
          scrollport, which is what a sticky header pins to. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        <ScrollAreaViewport
          ref={scrollerRef}
          // The days read as one page, so the caret and a selection of rows step from one to the next.
          data-entry-page
          className="overscroll-contain [overflow-anchor:none] max-md:pb-(--tab-bar-clearance)"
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
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}

/**
 * The topmost day in view and where its top sat, retaken after each scroll and
 * render. A scroll is a frame old at most when a render corrects against it.
 */
type ScrollAnchor = { readonly dayKey: string; readonly topPx: number };

/** A pane's top edge below the scroller's, negative once it has scrolled past. */
function paneTop(scroller: HTMLElement, pane: HTMLElement): number {
  return pane.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

function anchorAt(scroller: HTMLElement): ScrollAnchor | null {
  for (const pane of scroller.querySelectorAll<HTMLElement>("[data-day-pane]")) {
    const topPx = paneTop(scroller, pane);
    if (topPx + pane.offsetHeight <= 0 || pane.dataset.dayKey === undefined) continue;
    return { dayKey: pane.dataset.dayKey, topPx };
  }
  return null;
}

/** The recap slot after a week's Sunday, while the week has or can have a recap. */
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

/**
 * One day. Memoized, since Home re-renders as the reader scrolls from day to
 * day and no day has changed then. Its props are stable for that reason.
 */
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
  // A tap on the day's blank space, below its entries, starts a note there.
  // Only a press on the pane itself or its empty list counts, so taps on
  // rows, the header or the placeholder do what they already do.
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
      // Spacing sits below the entries, never above the header: a jump puts a
      // pane's top edge at the scroller's, so anything above the header pushes
      // it off the line the header is stuck on.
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
      <DayEventsButton date={day.date} />
      <EntryArea dayKey={day.key} nodes={day.entries} editor={editor} onPickDate={onPickDate} />
    </section>
  );
});

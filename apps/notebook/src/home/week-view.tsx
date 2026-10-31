import { PlusIcon } from "@phosphor-icons/react";
import { Button, ScrollArea, ScrollAreaViewport } from "@studio/ui";
import { formatCalendarDate, localDayKey, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { cx } from "class-variance-authority";
import { Fragment, useEffect, useLayoutEffect, useRef } from "react";
import type { Ref } from "react";
import { DayHeader } from "./day-header";
import { EntryArea } from "../editor/entry-area";
import type { EntryAreaActions } from "../editor/entry-area";
import type { EntryDay } from "@studio/notebook-core/entries/entry-model";
import type { Editing } from "../editor/use-entry-editor";
import { HabitIcon } from "../habits/habit-icon";
import type { HabitLane } from "@studio/notebook-core/habits/habit-lanes";
import type { DayHabit } from "@studio/notebook-core/habits/habit-queries";
import type { HabitID } from "@studio/notebook-core/habits/habit-schema";
import { RecapSlot } from "../recaps/recap-slot";
import type { Recap } from "@studio/notebook-core/recaps/recap-schema";
import { canRecap } from "../recaps/recap-week";

/** How close to an edge the reader gets before the next weeks are added. */
const EXTEND_THRESHOLD_PX = 600;

export function WeekView({
  days,
  today,
  habitsByDay,
  lanesByWeek,
  recapsByWeek,
  editing,
  actions,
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
  /** Each week's recap, keyed by its Monday. */
  /** Each week's habit lanes, keyed by its Monday. */
  lanesByWeek: Map<DayKey, HabitLane[]>;
  recapsByWeek: Map<DayKey, Recap>;
  editing: Editing | null;
  actions: EntryAreaActions;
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
  const todayKey = localDayKey(today);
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

      const scrollerTop = scroller.getBoundingClientRect().top;
      let closest: HTMLElement | null = null;
      let closestDistance = Number.POSITIVE_INFINITY;
      for (const section of scroller.querySelectorAll<HTMLElement>("[data-day-pane]")) {
        const distance = Math.abs(section.getBoundingClientRect().top - scrollerTop);
        if (distance < closestDistance) {
          closest = section;
          closestDistance = distance;
        }
      }

      const dayKey = parseDayKey(closest?.dataset.dayKey, "day key");
      const visibleDate = dayKey.ok
        ? days.find((day) => day.key === dayKey.value)?.date
        : undefined;
      if (visibleDate) onVisibleDateChange(visibleDate);
      anchorRef.current = anchorAt(scroller);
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
          className="snap-y snap-proximity overscroll-contain [overflow-anchor:none] max-lg:pb-(--tab-bar-clearance)"
          onScroll={followScroll}
        >
          {days.map((day, index) => (
            <Fragment key={day.key}>
              <DayPane
                sectionRef={day.key === targetKey ? targetRef : undefined}
                day={day}
                // Snapping to more days left too little room between snap points
                // for a scroll to come to rest anywhere else. The jump target snaps
                // too, or a jump to a day near today snaps back to today.
                snaps={day.key === todayKey || day.key === targetKey}
                habits={habitsByDay.get(day.key) ?? []}
                editing={editing}
                actions={actions}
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
    <div className="mx-auto w-full max-w-3xl px-3 pb-10 last:min-h-full max-sm:pointer-coarse:px-5 sm:px-6">
      <RecapSlot weekStart={weekStart} days={days} lanes={lanes} recap={recap} today={today} />
    </div>
  );
}

function DayPane({
  sectionRef,
  day,
  snaps,
  habits,
  editing,
  actions,
  onToggleHabit,
}: {
  sectionRef?: Ref<HTMLElement>;
  day: EntryDay;
  snaps: boolean;
  habits: DayHabit[];
  editing: Editing | null;
  actions: EntryAreaActions;
  onToggleHabit: (id: HabitID, dayKey: DayKey) => void;
}) {
  return (
    <section
      ref={sectionRef}
      data-day-key={day.key}
      data-day-pane
      // Spacing sits below the entries, never above the header: a pane snaps to
      // its top edge, so anything above the header pushes it off the line the
      // header is stuck on.
      className={cx(
        "mx-auto min-h-64 w-full max-w-3xl px-3 pb-10 last:min-h-full max-sm:pointer-coarse:px-5 sm:px-6",
        snaps && "snap-start",
      )}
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
                <HabitIcon icon={habit.icon} filled={done} />
              </Button>
            ))}
            <Button
              intent="ghost"
              size="icon-sm"
              aria-label={`Add entry on ${formatCalendarDate(day.date, { month: "long" })}`}
              onClick={() => actions.addEntryAtEnd(day.date)}
            >
              <PlusIcon />
            </Button>
          </span>
        }
      />
      <EntryArea
        dayKey={day.key}
        nodes={day.entries}
        editing={editing}
        actions={actions}
        list="day"
      />
    </section>
  );
}

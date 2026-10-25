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
import type { EntryDay } from "../entries/entry-model";
import type { Editing } from "../editor/use-entry-editor";
import { HabitIcon } from "../habits/habit-icon";
import type { HabitLane } from "../habits/habit-lanes";
import type { DayHabit } from "../habits/habit-queries";
import type { HabitID } from "../habits/habit-schema";
import { RecapSlot } from "../recaps/recap-slot";
import type { Recap } from "../recaps/recap-schema";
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
  // The scroll height measured just before earlier days were requested, and a
  // latch so one request is not repeated on every frame until it lands.
  const heightBeforePrependRef = useRef<number | null>(null);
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
    // A jump replaces the window, so any prepend measured against the old one
    // is stale. Clearing it here relies on this effect running first.
    heightBeforePrependRef.current = null;
    if (!scroller || !target) return;

    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }, [scrollRequest, targetKey]);

  // Earlier days push everything below them down by exactly the height they
  // add, so restoring that much scroll leaves the reader where they were.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const heightBeforePrepend = heightBeforePrependRef.current;
    heightBeforePrependRef.current = null;
    if (!scroller || heightBeforePrepend === null) return;

    scroller.scrollTop += scroller.scrollHeight - heightBeforePrepend;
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
      extendNearEdges(scroller);
    });
  };

  // Measured on the way out, before the new days render, because the height
  // they add is only knowable as a difference against this.
  const extendNearEdges = (scroller: HTMLDivElement) => {
    if (scroller.scrollTop < EXTEND_THRESHOLD_PX) {
      if (heightBeforePrependRef.current !== null) return;
      heightBeforePrependRef.current = scroller.scrollHeight;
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

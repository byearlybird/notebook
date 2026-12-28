import { CaretRightIcon, RowsIcon, SparkleIcon } from "@phosphor-icons/react";
import { Button, Card, EmptyState, Working } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  dateRange,
  formatWeek,
  localDayFromKey,
  localDayKey,
  startOfWeek,
} from "../utils/date";
import { plural } from "../utils/plural";
import { ScrollPane } from "../shared/scroll-pane";
import type { EntryDay, EntryNode } from "../libs/entries/entry-model";
import { useHomeEntries } from "../entries/use-home-entries";
import { useNotebookQuery } from "../use-notebook";
import { HabitIcon } from "../habits/habit-icon";
import { habitWeeks } from "../libs/habits/habit-lanes";
import type { HabitLane } from "../libs/habits/habit-lanes";
import { useDayHabits } from "../habits/use-habits";
import { useWeekRecaps } from "../recaps/recap-queries";
import type { Recap } from "../libs/recaps/recap-schema";
import { RecapFailure } from "../recaps/recap-slot";
import { RecapMark, RecapSummary } from "../recaps/recap-text";
import { canRecap } from "../libs/recaps/recap-week";
import { useRecapRequest } from "../recaps/recapping";

const WEEKS_PER_PAGE = 8;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Rounding absorbs a daylight-saving hour.
function weeksBetween(earlierMonday: Date, laterMonday: Date): number {
  return Math.round((laterMonday.getTime() - earlierMonday.getTime()) / WEEK_MS);
}

const weekGapRuleVariants = cva("h-8 border-l-2 border-dotted", {
  variants: {
    selected: {
      true: "border-accent",
      false: "border-border-strong",
    },
  },
  defaultVariants: {
    selected: false,
  },
});

type TaskCounts = { done: number; open: number };

function countTasks(days: readonly EntryDay[]): TaskCounts {
  const counts = { done: 0, open: 0 };
  const visit = (entry: EntryNode) => {
    if (entry.kind === "task" && entry.status === "complete") counts.done += 1;
    if (entry.kind === "task" && entry.status === "incomplete") counts.open += 1;
    for (const child of entry.children) visit(child);
  };
  for (const day of days) for (const entry of day.entries) visit(entry);
  return counts;
}

export function WeeksView({
  today,
  selectedDate,
  scrollRequest,
  onOpenWeek,
}: {
  today: Date;
  selectedDate: Date;
  scrollRequest: number;
  onOpenWeek: (weekStart: Date) => void;
}) {
  const [weekCount, setWeekCount] = useState(WEEKS_PER_PAGE);
  const [scrolledRequest, setScrolledRequest] = useState(scrollRequest);
  const viewportRef = useRef<HTMLDivElement>(null);
  const thisWeek = startOfWeek(today);
  const thisWeekKey = localDayKey(thisWeek);
  const selectedWeek = startOfWeek(selectedDate);
  const selectedBack = weeksBetween(selectedWeek, thisWeek);
  const scrollPending = scrollRequest !== scrolledRequest;
  if (scrollPending && selectedBack >= weekCount) {
    setWeekCount(Math.ceil((selectedBack + 1) / WEEKS_PER_PAGE) * WEEKS_PER_PAGE);
  }

  // Keyed by the week's day key, so a new Date for the same day reads nothing again.
  const { weekStarts, dates } = useMemo(() => {
    const newestWeek = localDayFromKey(thisWeekKey);
    const oldest = addDays(newestWeek, -7 * (weekCount - 1));
    return {
      weekStarts: Array.from({ length: weekCount }, (_, back) => addDays(newestWeek, -7 * back)),
      dates: dateRange(oldest, 7 * weekCount),
    };
  }, [thisWeekKey, weekCount]);
  const days = useHomeEntries(dates);
  // Null once read means nothing is written; undefined means it isn't read yet.
  const earliestDay = useNotebookQuery("earliestEntryDay", []);
  const firstRead = dates[0];
  const hasEarlier =
    earliestDay != null && firstRead !== undefined && earliestDay < localDayKey(firstRead);
  const byDay = useDayHabits(dates);
  const recapsByWeek = useWeekRecaps(dates);
  const lanesByWeek = useMemo(() => byDay && habitWeeks(byDay, weekStarts), [byDay, weekStarts]);

  const writtenWeeks = weekStarts
    .map((weekStart, back) => {
      const offset = 7 * (weekCount - 1 - back);
      return { weekStart, back, days: days.slice(offset, offset + 7) };
    })
    .filter((week) => week.days.some((day) => day.entries.length > 0));

  const landingBack = writtenWeeks.find((week) => week.back >= selectedBack)?.back;

  useLayoutEffect(() => {
    if (!scrollPending) return;
    const target = viewportRef.current?.querySelector("[data-scroll-target]");
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    setScrolledRequest(scrollRequest);
  }, [scrollPending, scrollRequest, landingBack]);

  return (
    <ScrollPane ref={viewportRef}>
      <div className="flex w-full flex-col gap-3 px-4 pt-2 pb-10 lg:px-6">
        {writtenWeeks.map((week, index) => {
          const newer = writtenWeeks[index - 1];
          const skipped = newer ? week.back - newer.back - 1 : 0;
          const gapHoldsSelected =
            newer !== undefined && selectedBack > newer.back && selectedBack < week.back;
          const landsHere = scrollPending && week.back === landingBack;
          return (
            <Fragment key={week.weekStart.getTime()}>
              {skipped > 0 ? (
                <WeekGap
                  weeks={skipped}
                  nothingWrittenIn={gapHoldsSelected ? selectedWeek : undefined}
                  today={today}
                  scrollTarget={scrollPending && gapHoldsSelected}
                />
              ) : null}
              <WeekCard
                selected={week.back === selectedBack}
                scrollTarget={landsHere && !gapHoldsSelected}
                weekStart={week.weekStart}
                days={week.days}
                recap={recapsByWeek.get(localDayKey(week.weekStart))}
                lanes={lanesByWeek?.get(localDayKey(week.weekStart)) ?? []}
                today={today}
                onOpen={() => onOpenWeek(week.weekStart)}
              />
            </Fragment>
          );
        })}
        {hasEarlier ? (
          <Button
            intent="ghost"
            size="sm"
            className="self-center"
            onClick={() => {
              // Reading further back for itself, not for a pick still waiting to land.
              setScrolledRequest(scrollRequest);
              setWeekCount((count) => count + WEEKS_PER_PAGE);
            }}
          >
            Earlier weeks
          </Button>
        ) : null}
        {earliestDay === null ? (
          <EmptyState
            icon={RowsIcon}
            title="No weeks yet"
            detail="Each week you write in gets a card here."
          />
        ) : null}
      </div>
    </ScrollPane>
  );
}

function WeekCard({
  selected,
  scrollTarget,
  weekStart,
  days,
  recap,
  lanes,
  today,
  onOpen,
}: {
  selected: boolean;
  scrollTarget: boolean;
  weekStart: Date;
  days: EntryDay[];
  recap: Recap | undefined;
  lanes: HabitLane[];
  today: Date;
  onOpen: () => void;
}) {
  const week = formatWeek(weekStart, today);
  const tasks = countTasks(days);
  return (
    <Card
      render={
        <article
          aria-label={`Week of ${week}`}
          aria-current={selected ? "date" : undefined}
          data-scroll-target={scrollTarget ? "" : undefined}
        />
      }
      className="scroll-mt-3 px-5 py-4 transition-colors aria-current:border-accent"
    >
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="flex flex-1 items-center gap-1.5 text-subhead font-semibold">
          {recap ? <RecapMark /> : null}
          {week}
        </h2>
        <p className="flex gap-3 text-caption text-text-muted tabular-nums">
          <span>{tasks.done} done</span>
          {tasks.open > 0 ? <span>{tasks.open} open</span> : null}
        </p>
      </header>
      {recap ? (
        <RecapSummary summary={recap.summary} />
      ) : (
        <div className="mt-2">
          <RecapRequest weekStart={weekStart} days={days} lanes={lanes} today={today} />
        </div>
      )}
      <footer className="mt-3 flex items-center gap-4">
        <ul className="flex flex-1 flex-wrap gap-x-4 gap-y-1">
          {lanes.map((lane) => (
            <li
              key={lane.habit.id}
              className="flex items-center gap-1.5 text-caption text-text-muted tabular-nums [&>svg]:size-3.5"
            >
              <HabitIcon icon={lane.habit.icon} />
              <span className="sr-only">{lane.habit.name}</span>
              {lane.doneCount}
            </li>
          ))}
        </ul>
        <Button intent="ghost" size="sm" className="-my-1 -mr-2" onClick={onOpen}>
          Open
          <CaretRightIcon aria-hidden="true" />
        </Button>
      </footer>
    </Card>
  );
}

function WeekGap({
  weeks,
  nothingWrittenIn,
  today,
  scrollTarget,
}: {
  weeks: number;
  nothingWrittenIn: Date | undefined;
  today: Date;
  scrollTarget: boolean;
}) {
  return (
    <div
      data-scroll-target={scrollTarget ? "" : undefined}
      className="flex scroll-mt-3 flex-col items-center gap-1"
    >
      <div
        role="separator"
        aria-label={`${plural(weeks, "week")} with nothing written`}
        className={weekGapRuleVariants({ selected: nothingWrittenIn !== undefined })}
      />
      {nothingWrittenIn ? (
        <p className="text-caption text-accent">
          Nothing written {formatWeek(nothingWrittenIn, today)}
        </p>
      ) : null}
    </div>
  );
}

function RecapRequest({
  weekStart,
  days,
  lanes,
  today,
}: {
  weekStart: Date;
  days: EntryDay[];
  lanes: HabitLane[];
  today: Date;
}) {
  const { recapping, request } = useRecapRequest(weekStart, days, lanes);

  if (recapping?.kind === "working") {
    return <Working className="text-label">Recapping…</Working>;
  }
  if (!canRecap(weekStart, today, days, lanes)) {
    return <p className="text-label text-text-muted">The recap is ready once Sunday comes.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {recapping?.kind === "failed" ? <RecapFailure message={recapping.message} /> : null}
      <Button intent="ghost" size="sm" className="-ml-2" onClick={request}>
        <SparkleIcon aria-hidden="true" />
        {recapping?.kind === "failed" ? "Try again" : "Recap this week"}
      </Button>
    </div>
  );
}

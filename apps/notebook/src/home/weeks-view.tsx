import { CaretRightIcon, SparkleIcon } from "@phosphor-icons/react";
import { Button, ScrollArea, ScrollAreaViewport, Working } from "@studio/ui";
import { addDays, dateRange, localDayFromKey, localDayKey, startOfWeek } from "@studio/utils";
import { Fragment, useMemo, useState } from "react";
import type { EntryDay, EntryNode } from "@studio/notebook-core/entries/entry-model";
import { useHomeEntries } from "../entries/use-home-entries";
import { HabitIcon } from "../habits/habit-icon";
import { habitWeeks, laneCount } from "@studio/notebook-core/habits/habit-lanes";
import type { HabitLane } from "@studio/notebook-core/habits/habit-lanes";
import { useDayHabits } from "../habits/use-habits";
import { useWeekRecaps } from "../recaps/recap-queries";
import type { Recap } from "@studio/notebook-core/recaps/recap-schema";
import { RecapFailure } from "../recaps/recap-slot";
import { canRecap, formatWeek } from "../recaps/recap-week";
import { useRecapRequest } from "../recaps/recapping";

const WEEKS_PER_PAGE = 8;

type TaskCounts = { done: number; open: number };

/** Tasks done and still open across a week's trees, nested ones included. */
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

/**
 * Home folded to one card per week written in, newest first: the week's
 * recap, its task counts and its habits, to skim without scrolling past every
 * day. Opening a week returns to the days at its Monday.
 */
export function WeeksView({
  today,
  onOpenWeek,
}: {
  today: Date;
  onOpenWeek: (weekStart: Date) => void;
}) {
  const [weekCount, setWeekCount] = useState(WEEKS_PER_PAGE);
  const thisWeekKey = localDayKey(startOfWeek(today));
  // Keyed by the week's day key, so a new Date for the same day reads nothing again.
  const { weekStarts, dates } = useMemo(() => {
    const thisWeek = localDayFromKey(thisWeekKey);
    const oldest = addDays(thisWeek, -7 * (weekCount - 1));
    return {
      weekStarts: Array.from({ length: weekCount }, (_, back) => addDays(thisWeek, -7 * back)),
      dates: dateRange(oldest, 7 * weekCount),
    };
  }, [thisWeekKey, weekCount]);
  const { days } = useHomeEntries(dates);
  const byDay = useDayHabits(dates);
  const recapsByWeek = useWeekRecaps(dates);
  const lanesByWeek = useMemo(
    () => byDay && habitWeeks(byDay, weekStarts, today),
    [byDay, weekStarts, today],
  );

  // Only weeks with entries get a card, each knowing how many weeks back it is.
  const writtenWeeks = weekStarts
    .map((weekStart, back) => {
      // dates runs oldest first, so the week `back` weeks ago starts this far in.
      const offset = 7 * (weekCount - 1 - back);
      return { weekStart, back, days: days.slice(offset, offset + 7) };
    })
    .filter((week) => week.days.some((day) => day.entries.length > 0));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg max-lg:order-last lg:h-full">
      {/* The same band as the days', so the first card lands level with the sidebar. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        <ScrollAreaViewport className="overscroll-contain max-lg:pb-(--tab-bar-clearance)">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pt-2 pb-10 max-sm:pointer-coarse:px-5 sm:px-6">
            {writtenWeeks.map((week, index) => {
              // A run of empty weeks between two cards is one gap; those before
              // the newest card or after the oldest aren't between anything.
              const newer = writtenWeeks[index - 1];
              const skipped = newer ? week.back - newer.back - 1 : 0;
              return (
                <Fragment key={week.weekStart.getTime()}>
                  {skipped > 0 ? <WeekGap weeks={skipped} /> : null}
                  <WeekCard
                    weekStart={week.weekStart}
                    days={week.days}
                    recap={recapsByWeek.get(localDayKey(week.weekStart))}
                    lanes={lanesByWeek?.[week.back]?.lanes ?? []}
                    today={today}
                    onOpen={() => onOpenWeek(week.weekStart)}
                  />
                </Fragment>
              );
            })}
            <Button
              intent="ghost"
              size="sm"
              className="self-center"
              onClick={() => setWeekCount((count) => count + WEEKS_PER_PAGE)}
            >
              Earlier weeks
            </Button>
          </div>
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}

function WeekCard({
  weekStart,
  days,
  recap,
  lanes,
  today,
  onOpen,
}: {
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
    <article
      aria-label={`Week of ${week}`}
      className="rounded-content border border-border bg-surface px-5 py-4"
    >
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="flex flex-1 items-center gap-1.5 font-display text-subhead font-semibold">
          {recap ? (
            <SparkleIcon aria-hidden="true" weight="fill" className="size-3.5 text-accent" />
          ) : null}
          {week}
        </h2>
        <p className="flex gap-3 text-caption text-text-muted tabular-nums">
          <span>{tasks.done} done</span>
          {tasks.open > 0 ? <span>{tasks.open} open</span> : null}
        </p>
      </header>
      <div className="mt-2">
        {recap ? (
          <p className="whitespace-pre-line">{recap.summary}</p>
        ) : (
          <RecapRequest weekStart={weekStart} days={days} lanes={lanes} today={today} />
        )}
      </div>
      <footer className="mt-3 flex items-center gap-4">
        <ul className="flex flex-1 flex-wrap gap-x-4 gap-y-1">
          {lanes.map((lane) => (
            <li
              key={lane.habit.id}
              className="flex items-center gap-1.5 text-caption text-text-muted tabular-nums [&>svg]:size-3.5"
            >
              <HabitIcon icon={lane.habit.icon} />
              <span className="sr-only">{lane.habit.name}</span>
              {laneCount(lane)}
            </li>
          ))}
        </ul>
        <Button intent="ghost" size="sm" className="-my-1 -mr-2" onClick={onOpen}>
          Open
          <CaretRightIcon aria-hidden="true" />
        </Button>
      </footer>
    </article>
  );
}

/** A dotted rule standing in for weeks with nothing written between two cards. */
function WeekGap({ weeks }: { weeks: number }) {
  return (
    <div
      role="separator"
      aria-label={`${weeks} ${weeks === 1 ? "week" : "weeks"} with nothing written`}
      className="mx-auto h-8 border-l-2 border-dotted border-border-strong"
    />
  );
}

/** Where a week without a recap offers one, as its slot between the days does. */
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

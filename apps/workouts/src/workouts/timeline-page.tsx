import { StartWorkoutSheet } from "../routines/start-workout-sheet";
import { SettingsButton } from "../settings/settings-button";
import { WorkoutRow } from "./workout-row";
import { useWorkoutsSpace } from "../db";
import { readRoutinesInfo } from "../routines/routine-queries";
import { readWorkoutsInfo } from "./workout-queries";
import type { WorkoutInfo } from "./workout-queries";
import { useStartWorkout } from "./use-start-workout";
import { formatDay } from "./format-day";
import { Page, PageCover, save, useLiveQuery } from "@studio/app";
import { Button, EmptyState } from "@studio/ui";
import { localDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { BarbellIcon, PlusIcon, SpinnerIcon } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";

/** Runs of workouts started on the same day, newest first like the list itself */
function groupByDay(workouts: WorkoutInfo[]) {
  const days: { key: DayKey; date: Date; workouts: WorkoutInfo[] }[] = [];
  for (const workout of workouts) {
    const date = new Date(workout.startTime);
    const key = localDayKey(date);
    const last = days.at(-1);
    if (last?.key === key) last.workouts.push(workout);
    else days.push({ key, date, workouts: [workout] });
  }
  return days;
}

/** Home: every workout, newest first. On desktop it's the list beside the open workout. */
export function TimelinePage() {
  const space = useWorkoutsSpace();
  const workouts = useLiveQuery(space, (tx) => readWorkoutsInfo(tx), []);
  const days = useMemo(() => groupByDay(workouts ?? []), [workouts]);

  return (
    <Page
      cover={
        <PageCover
          title="Home"
          actions={
            <>
              <SettingsButton />
              <StartWorkoutButton />
            </>
          }
        />
      }
    >
      {!workouts ? (
        <SpinnerIcon className="mx-auto mt-30 animate-spin" />
      ) : workouts.length === 0 ? (
        <EmptyState
          icon={BarbellIcon}
          title="No workouts yet."
          detail="Tap the plus button to start one from your routines."
        />
      ) : (
        days.map((day) => (
          <section key={day.key} className="flex flex-col gap-1">
            <h2 className="font-display text-label font-medium text-text-muted">
              {formatDay(day.date)}
            </h2>
            <ul className="flex flex-col">
              {day.workouts.map((workout) => (
                <li key={workout.id}>
                  <WorkoutRow
                    workoutId={workout.id}
                    title={workout.name}
                    setCount={workout.setCount}
                    completeSets={workout.completeSets}
                    tonnage={workout.tonnage}
                    exercises={workout.exercises}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Page>
  );
}

/** Home's + button and the sheet it opens, picking a routine to start a workout from */
function StartWorkoutButton() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const start = useStartWorkout();
  const routines = useLiveQuery(useWorkoutsSpace(), readRoutinesInfo, []);

  return (
    <>
      <Button intent="ghost" size="icon" aria-label="Start a workout" onClick={() => setOpen(true)}>
        <PlusIcon />
      </Button>
      <StartWorkoutSheet
        open={open}
        onOpenChange={setOpen}
        routines={routines}
        // The timeline stays mounted while the started workout opens, so close it here
        onStart={(routineId) => {
          setOpen(false);
          save(start(routineId));
        }}
        // Switching tabs replaces the entry, as TabNav does
        onOpenLibrary={() => navigate({ to: "/library", replace: true })}
      />
    </>
  );
}

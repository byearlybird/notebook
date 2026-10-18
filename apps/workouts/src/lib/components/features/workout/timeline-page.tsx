import { EmptyMessage } from "$lib/components/shared/empty-message";
import { Page } from "$lib/components/page/page";
import { PageHeader } from "$lib/components/page/page-header";
import { StartWorkoutSheet } from "$lib/components/features/routine/start-workout-sheet";
import { SettingsButton } from "$lib/components/features/settings/settings-button";
import { WorkoutCard } from "$lib/components/features/workout/workout-card";
import { useLiveData } from "$lib/db/db";
import { readRoutinesInfo } from "$lib/db/queries/routines";
import { readWorkoutsInfo, type WorkoutInfo } from "$lib/db/queries/workouts";
import { useStartWorkout } from "$lib/state/use-start-workout";
import { formatDay } from "$lib/utils/format";
import { Button } from "@studio/ui";
import { PlusIcon, SpinnerIcon } from "@phosphor-icons/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";

/** Runs of workouts started on the same day, newest first like the list itself */
function groupByDay(workouts: WorkoutInfo[]) {
  const days: { key: string; date: Date; workouts: WorkoutInfo[] }[] = [];
  for (const workout of workouts) {
    const date = new Date(workout.startTime);
    const key = date.toDateString();
    const last = days.at(-1);
    if (last?.key === key) last.workouts.push(workout);
    else days.push({ key, date, workouts: [workout] });
  }
  return days;
}

/** Home: every workout, newest first. On desktop it's the list beside the open workout. */
export function TimelinePage() {
  const workouts = useLiveData((tx) => readWorkoutsInfo(tx), []);
  const days = useMemo(() => groupByDay(workouts ?? []), [workouts]);

  return (
    <Page>
      <PageHeader
        title="Home"
        actions={
          <>
            <SettingsButton />
            <StartWorkoutButton />
          </>
        }
      />
      {!workouts ? (
        <SpinnerIcon className="mx-auto mt-30 animate-spin" />
      ) : workouts.length === 0 ? (
        <EmptyMessage
          header="No workouts yet."
          message="Tap the plus button to start one from your routines."
        />
      ) : (
        days.map((day) => (
          <section key={day.key} className="flex flex-col gap-3">
            <h2 className="font-display text-label font-medium text-text-muted">
              {formatDay(day.date)}
            </h2>
            {day.workouts.map((workout) => (
              <WorkoutCard
                key={workout.id}
                render={<Link to="/workouts/$workoutId" params={{ workoutId: workout.id }} />}
                title={workout.name}
                setCount={workout.setCount}
                completeSets={workout.completeSets}
                tonnage={workout.tonnage}
              />
            ))}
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
  const routines = useLiveData(readRoutinesInfo, []);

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
          void start(routineId);
        }}
        // Switching tabs replaces the entry, as TabNav does
        onOpenLibrary={() => navigate({ to: "/library", replace: true })}
      />
    </>
  );
}

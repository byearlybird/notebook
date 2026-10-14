import { BusinessClipboard } from "$lib/assets";
import { EmptyMessage, Page, PageHeader, StartWorkoutSheet, WorkoutCard } from "$lib/components";
import { getRoutinesInfo, getWorkoutsInfo, startWorkout, type WorkoutInfo } from "$lib/db";
import { formatDay } from "$lib/utils";
import { Button } from "@studio/ui";
import { PlusIcon, SpinnerIcon } from "@phosphor-icons/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useRef, useState } from "react";

export const Route = createFileRoute("/_tabs/")({
  component: Home,
});

/** Runs of workouts started on the same day, newest first like the list itself */
function groupByDay(workouts: WorkoutInfo[]) {
  const days: { key: string; date: Date; workouts: WorkoutInfo[] }[] = [];
  for (const workout of workouts) {
    const key = workout.startTime.toDateString();
    const last = days.at(-1);
    if (last?.key === key) last.workouts.push(workout);
    else days.push({ key, date: workout.startTime, workouts: [workout] });
  }
  return days;
}

function Home() {
  const navigate = useNavigate();
  const [startOpen, setStartOpen] = useState(false);

  const workouts = useLiveQuery(() => getWorkoutsInfo());
  const routines = useLiveQuery(() => getRoutinesInfo());
  const days = useMemo(() => groupByDay(workouts ?? []), [workouts]);

  // A second tap before the sheet closes would start a duplicate workout
  const starting = useRef(false);

  async function start(routineId: string) {
    if (starting.current) return;
    starting.current = true;
    let workoutId: string;
    try {
      workoutId = await startWorkout(routineId);
    } finally {
      starting.current = false;
    }
    setStartOpen(false);
    void navigate({ to: "/workouts/$workoutId", params: { workoutId } });
  }

  return (
    <Page>
      <PageHeader
        title="Home"
        actions={
          <Button
            intent="ghost"
            size="icon"
            aria-label="Start a workout"
            onClick={() => setStartOpen(true)}
          >
            <PlusIcon />
          </Button>
        }
      />
      {!workouts ? (
        <SpinnerIcon className="mx-auto mt-30 animate-spin" />
      ) : workouts.length === 0 ? (
        <>
          <EmptyMessage
            header="No workouts yet."
            message="Tap the plus button to start one from your routines."
          />
          <BusinessClipboard />
        </>
      ) : (
        days.map((day) => (
          <section key={day.key} className="flex flex-col gap-3">
            <h2 className="font-display text-label font-medium text-text-muted">
              {formatDay(day.date)}
            </h2>
            {day.workouts.map((workout) => (
              <Link
                key={workout.id}
                className="group"
                to="/workouts/$workoutId"
                params={{ workoutId: workout.id }}
              >
                <WorkoutCard
                  title={workout.name}
                  setCount={workout.setCount}
                  completeSets={workout.completeSets}
                  tonnage={workout.tonnage}
                />
              </Link>
            ))}
          </section>
        ))
      )}

      <StartWorkoutSheet
        open={startOpen}
        onOpenChange={setStartOpen}
        routines={routines}
        onStart={start}
        // Switching tabs replaces the entry, as TabNav does
        onOpenLibrary={() => navigate({ to: "/library", replace: true })}
      />
    </Page>
  );
}

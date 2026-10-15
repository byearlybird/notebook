import { BusinessClipboard } from "$lib/assets/BusinessClipboard";
import { EmptyMessage } from "$lib/components/shared/EmptyMessage";
import { Page } from "$lib/components/page/Page";
import { PageHeader } from "$lib/components/page/PageHeader";
import { StartWorkoutSheet } from "$lib/components/features/routine/StartWorkoutSheet";
import { WorkoutCard } from "$lib/components/features/workout/WorkoutCard";
import { getRoutinesInfo } from "$lib/db/queries/routines";
import { getWorkoutsInfo, type WorkoutInfo } from "$lib/db/queries/workouts";
import { useStartWorkout } from "$lib/state/useStartWorkout";
import { formatDay } from "$lib/utils/format";
import { Button } from "@studio/ui";
import { PlusIcon, SpinnerIcon } from "@phosphor-icons/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";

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
  const start = useStartWorkout();

  const workouts = useLiveQuery(() => getWorkoutsInfo());
  const routines = useLiveQuery(() => getRoutinesInfo());
  const days = useMemo(() => groupByDay(workouts ?? []), [workouts]);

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

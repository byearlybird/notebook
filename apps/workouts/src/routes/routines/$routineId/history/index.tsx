import { BusinessClipboard } from "$lib/assets";
import { EmptyMessage, Page, PageHeader, WorkoutCard } from "$lib/components";
import { db, getWorkoutsInfo } from "$lib/db";
import { dateFormatter } from "$lib/utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";

export const Route = createFileRoute("/routines/$routineId/history/")({
  component: RoutineHistory,
});

function RoutineHistory() {
  const { routineId } = Route.useParams();

  const routine = useLiveQuery(() => db.routines.get(routineId), [routineId]);
  const workouts = useLiveQuery(() => getWorkoutsInfo(routineId), [routineId]);

  return (
    <Page>
      {/* Workouts outlive their routine, so a deleted routine's name comes from its workouts */}
      <PageHeader title={routine?.name ?? workouts?.[0]?.name} backHref={`/routines/${routineId}`}>
        <p className="font-display text-subhead text-accent">History</p>
      </PageHeader>
      {workouts?.length === 0 && (
        <>
          <EmptyMessage
            header="No history yet."
            message="Workouts of this routine will appear here."
          />
          <BusinessClipboard />
        </>
      )}
      <section className="flex flex-col gap-4">
        {workouts?.map((workout) => (
          <Link
            key={workout.id}
            className="group"
            to="/workouts/$workoutId"
            params={{ workoutId: workout.id }}
          >
            <WorkoutCard
              title={dateFormatter.format(workout.startTime)}
              setCount={workout.setCount}
              completeSets={workout.completeSets}
              tonnage={workout.tonnage}
            />
          </Link>
        ))}
      </section>
    </Page>
  );
}

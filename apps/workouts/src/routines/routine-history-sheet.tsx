import { EmptyMessage } from "../page/empty-message.tsx";
import { useWorkoutsSpace } from "../db.ts";
import { readWorkoutsInfo } from "../workouts/workout-queries.ts";
import { useLiveQuery } from "@studio/app";
import { formatFullDate } from "@studio/utils";
import { Link } from "@tanstack/react-router";
import { Sheet } from "../page/sheet.tsx";
import { WorkoutCard } from "../workouts/workout-card.tsx";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routineId: string;
};

/** The workouts started from a routine, newest first; each opens the workout. */
export function RoutineHistorySheet({ open, onOpenChange, routineId }: Props) {
  const workouts = useLiveQuery(useWorkoutsSpace(), (tx) => readWorkoutsInfo(tx, routineId), [
    routineId,
  ]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="History">
      {workouts?.length === 0 && (
        <EmptyMessage
          header="No history yet."
          message="Workouts of this routine will appear here."
        />
      )}
      <section className="flex flex-col gap-4">
        {workouts?.map((workout) => (
          <WorkoutCard
            key={workout.id}
            render={<Link to="/workouts/$workoutId" params={{ workoutId: workout.id }} />}
            title={formatFullDate(new Date(workout.startTime))}
            setCount={workout.setCount}
            completeSets={workout.completeSets}
            tonnage={workout.tonnage}
          />
        ))}
      </section>
    </Sheet>
  );
}

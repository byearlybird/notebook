import { EmptyMessage } from "$lib/components/shared/empty-message";
import { useLiveData } from "$lib/db/db";
import { readWorkoutsInfo } from "$lib/db/queries/workouts";
import { formatFullDate } from "@studio/utils";
import { Link } from "@tanstack/react-router";
import { Sheet } from "../../shared/sheet";
import { WorkoutCard } from "../workout/workout-card";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routineId: string;
};

/** The workouts started from a routine, newest first; each opens the workout. */
export function RoutineHistorySheet({ open, onOpenChange, routineId }: Props) {
  const workouts = useLiveData((tx) => readWorkoutsInfo(tx, routineId), [routineId]);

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

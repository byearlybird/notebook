import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { useWorkoutsSpace } from "../db";
import { readWorkoutsInfo } from "../workouts/workout-queries";
import { useLiveQuery } from "@studio/app";
import { EmptyState, Sheet } from "@studio/ui";
import { formatFullDate } from "@studio/utils";
import { WorkoutRow } from "../workouts/workout-row";
import type { RoutineID } from "./routine-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routineId: RoutineID;
};

/** The workouts started from a routine, newest first; each opens the workout. */
export function RoutineHistorySheet({ open, onOpenChange, routineId }: Props) {
  const workouts = useLiveQuery(useWorkoutsSpace(), (tx) => readWorkoutsInfo(tx, routineId), [
    routineId,
  ]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="History">
      {workouts?.length === 0 && (
        <EmptyState
          icon={ClockCounterClockwiseIcon}
          title="No history yet."
          detail="Workouts of this routine will appear here."
        />
      )}
      <ul className="flex flex-col">
        {workouts?.map((workout) => (
          <li key={workout.id}>
            <WorkoutRow
              workoutId={workout.id}
              title={formatFullDate(new Date(workout.startTime))}
              setCount={workout.setCount}
              completeSets={workout.completeSets}
              tonnage={workout.tonnage}
              exercises={workout.exercises}
              ground="surface"
            />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

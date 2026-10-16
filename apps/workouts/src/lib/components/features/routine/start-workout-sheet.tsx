import type { RoutineInfo } from "$lib/db/queries/routines";
import { Button } from "@studio/ui";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { Sheet } from "../../shared/sheet";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** undefined while loading */
  routines?: RoutineInfo[];
  onStart: (routineId: string) => void;
  /** With nothing to start, where to go to make a routine */
  onOpenLibrary: () => void;
};

/** Picks a routine from the library to start a workout from. */
export function StartWorkoutSheet({ open, onOpenChange, routines, onStart, onOpenLibrary }: Props) {
  const isEmpty = routines?.length === 0;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Start a workout"
      description={isEmpty ? "Make a routine first." : "Its planned sets come along, ready to log."}
      footer={
        isEmpty && (
          <Button className="flex-1" onClick={onOpenLibrary}>
            Go to Routines
            <ArrowRightIcon />
          </Button>
        )
      }
    >
      <ul className="divide-y divide-border">
        {routines?.map((routine) => (
          <li key={routine.id}>
            <button
              type="button"
              className="flex w-full cursor-pointer flex-col gap-1 py-3 text-left transition-opacity active:opacity-60"
              onClick={() => onStart(routine.id)}
            >
              <span className="font-display text-subhead capitalize">{routine.name}</span>
              <span className="truncate text-text-muted">
                {routine.exercises.length > 0 ? routine.exercises.join(", ") : "No exercises yet"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

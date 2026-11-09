import { CircleIcon, InfoIcon, CheckCircleIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import type { Exercise, ExerciseID } from "./exercise-schema";

type Props = {
  exercises: Exercise[];
  selected: ReadonlySet<ExerciseID>;
  onAdd: (value: ExerciseID) => void;
  onRemove: (value: ExerciseID) => void;
  onSelectInfo: (value: ExerciseID) => void;
};

export function ExerciseSelectList({ exercises, selected, onAdd, onRemove, onSelectInfo }: Props) {
  return (
    <ul className="divide-border divide-y">
      {exercises.map((exercise) => {
        const isSelected = selected.has(exercise.id);

        return (
          <li key={exercise.id} className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={isSelected}
              className="flex flex-1 cursor-pointer items-center gap-3 py-3 text-left text-body transition-opacity active:opacity-60"
              onClick={() => {
                if (isSelected) {
                  onRemove(exercise.id);
                } else {
                  onAdd(exercise.id);
                }
              }}
            >
              {isSelected ? (
                <CheckCircleIcon weight="fill" className="text-accent shrink-0" />
              ) : (
                <CircleIcon className="text-text-muted shrink-0" />
              )}
              {exercise.name}
            </button>
            <Button
              intent="ghost"
              size="icon"
              aria-label={`About ${exercise.name}`}
              onClick={() => onSelectInfo(exercise.id)}
            >
              <InfoIcon />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

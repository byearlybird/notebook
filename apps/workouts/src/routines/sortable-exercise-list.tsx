import type { WeightUnit } from "../set-units";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Announcements, DragEndEvent, UniqueIdentifier } from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { DotsSixVerticalIcon } from "@phosphor-icons/react";
import { cx } from "class-variance-authority";
import { ExerciseItem } from "./exercise-item";
import type { RoutineExerciseID } from "./routine-schema";

type Exercise = {
  id: RoutineExerciseID;
  name: string;
  sets: number;
  count: number;
  weight: number;
  weightUnit: WeightUnit;
};

type Props = {
  exercises: Exercise[];
  onMove: (from: number, to: number) => void;
  onSelect: (id: RoutineExerciseID) => void;
};

/** A routine's exercises: tap one to edit it, or drag its handle to reorder. */
export function SortableExerciseList({ exercises, onMove, onSelect }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const nameOf = (id: UniqueIdentifier) => exercises.find((e) => e.id === id)?.name ?? "Exercise";
  const positionOf = (id: UniqueIdentifier) => exercises.findIndex((e) => e.id === id) + 1;

  // The defaults read out raw ids
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active.id)} moved to position ${positionOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${nameOf(active.id)} dropped at position ${positionOf(over.id)}.`
        : `${nameOf(active.id)} dropped.`,
    onDragCancel: ({ active }) => `Moving ${nameOf(active.id)} was cancelled.`,
  };

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onMove(positionOf(active.id) - 1, positionOf(over.id) - 1);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      accessibility={{ announcements }}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={exercises} strategy={verticalListSortingStrategy}>
        <ol className="flex flex-col gap-3">
          {exercises.map((exercise) => (
            <SortableExercise
              key={exercise.id}
              exercise={exercise}
              onSelect={() => onSelect(exercise.id)}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableExercise({ exercise, onSelect }: { exercise: Exercise; onSelect: () => void }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: exercise.id });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx(
        "relative flex items-center gap-1 rounded-content border border-border py-1 ps-1 pe-4",
        isDragging && "z-10 bg-surface-hover shadow-lifted",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        aria-label={`Reorder ${exercise.name}`}
        className="flex size-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-text-muted active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <DotsSixVerticalIcon className="size-5" />
      </button>
      <div className="min-w-0 flex-1">
        <ExerciseItem
          name={exercise.name}
          sets={exercise.sets}
          reps={exercise.count}
          weight={exercise.weight}
          weightUnit={exercise.weightUnit}
          onClick={onSelect}
        />
      </div>
    </li>
  );
}

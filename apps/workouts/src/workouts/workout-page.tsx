import { InstructionsDrawer } from "../exercises/instructions-drawer";
import { SetRow, SetRowLabels } from "./set-row";
import { Toolbar } from "../page/toolbar";
import { WeightUnitSelect } from "../settings/weight-unit-select";
import { WorkoutExerciseCard } from "./workout-exercise-card";
import { addWorkoutExercise, deleteWorkout, removeWorkoutExercise } from "./workout-mutations";
import { useWorkoutsSpace } from "../db";
import type { Exercise, ExerciseID } from "../exercises/exercise-schema";
import { newWorkoutSetID } from "./workout-schema";
import type { WorkoutExercise, WorkoutExerciseID, WorkoutID, WorkoutSet } from "./workout-schema";
import { NotFound, Page, PageHeader, save, useLeaveDetail, useLiveQuery } from "@studio/app";
import {
  Button,
  EmptyState,
  Input,
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  Sheet,
} from "@studio/ui";
import { formatFullDate } from "@studio/utils";
import { DEFAULT_SET } from "../set-units";
import type { TrackExercise } from "../set-units";
import { confirm } from "../page/confirm";
import { useExerciseSearch } from "../exercises/use-exercise-search";
import { useSheetSelection } from "../page/use-sheet-selection";
import { totalTonnage } from "./tonnage";
import { formatSetProgress, getCompletion } from "./completion";
import { getDefaultWeightUnit } from "../settings/default-weight-unit";
import {
  BarbellIcon,
  CheckCircleIcon,
  DotsThreeVerticalIcon,
  InfoIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useMemo, useState } from "react";

/** One workout and the sets logged for each of its exercises. On desktop it opens beside the timeline. */
export function WorkoutPage({
  workoutId,
  allExercises,
}: {
  workoutId: WorkoutID;
  allExercises: Exercise[];
}) {
  const space = useWorkoutsSpace();
  const { leave, leaving, backButton } = useLeaveDetail("/");

  const [addOpen, setAddOpen] = useState(false);
  // Whether each exercise the user folded or unfolded is folded; the rest fold once every set is done
  const [toggled, setToggled] = useState(new Map<WorkoutExerciseID, boolean>());

  const stored = useLiveQuery(
    space,
    async (tx) => ({
      workout: (await tx.get("workouts", workoutId)) ?? null,
      exercises: await tx.query("workoutExercises", {
        where: { workoutId },
        orderBy: { field: "order" },
      }),
      sets: await tx.query("workoutSets", {
        where: { workoutId },
        orderBy: { field: "order" },
      }),
    }),
    [workoutId],
  );
  // undefined while loading, null once it's gone (e.g. reached by swiping forward after a delete)
  const workout = stored?.workout;
  const exercises = stored?.exercises;
  const exerciseSets = stored?.sets;

  // Grouped once, since every logged rep or weight re-renders the page. Keyed by
  // workout exercise, not catalog id: a routine synced from two devices can hold
  // the same exercise twice, and each card owns only its own sets.
  const setsByExercise = useMemo(() => {
    const groups = new Map<WorkoutExerciseID, WorkoutSet[]>();
    for (const set of exerciseSets ?? []) {
      const group = groups.get(set.workoutExerciseId);
      if (group) group.push(set);
      else groups.set(set.workoutExerciseId, [set]);
    }
    return groups;
  }, [exerciseSets]);
  const setsOf = (workoutExerciseId: WorkoutExerciseID) =>
    setsByExercise.get(workoutExerciseId) ?? [];
  const withInstructions = useMemo(
    () => new Set(allExercises.filter((e) => e.instructions.length > 0).map((e) => e.id)),
    [allExercises],
  );
  const addedIds = useMemo(() => new Set(exercises?.map((e) => e.exerciseId)), [exercises]);
  const edit = useSheetSelection((id: WorkoutExerciseID) => exercises?.find((e) => e.id === id));
  // Keyed by catalog id
  const info = useSheetSelection((id: ExerciseID) => allExercises.find((e) => e.id === id));

  async function confirmDelete() {
    const confirmed = await confirm("This action cannot be reverted. Are you sure?", {
      title: "Delete workout",
      okLabel: "Delete",
    });

    if (confirmed) {
      leave();
      await deleteWorkout(space, workoutId);
    }
  }

  async function addExercise(exercise: Exercise) {
    if (addedIds.has(exercise.id)) return;
    await addWorkoutExercise(space, workoutId, exercise, getDefaultWeightUnit());
  }

  async function confirmRemove(exercise: WorkoutExercise) {
    const confirmed = await confirm(`Remove ${exercise.name} and its sets from this workout?`, {
      title: "Remove exercise",
      okLabel: "Remove",
    });

    if (confirmed) await removeWorkoutExercise(space, exercise);
  }

  async function addSet(exercise: WorkoutExercise) {
    const sets = setsOf(exercise.id);
    // A new set copies the exercise's first set, so a lifter only adjusts what changed
    const template: TrackExercise = sets[0] ?? {
      ...DEFAULT_SET,
      weightUnit: getDefaultWeightUnit(),
    };

    await space.insert("workoutSets", {
      id: newWorkoutSetID(),
      workoutId,
      workoutExerciseId: exercise.id,
      exerciseId: exercise.exerciseId,
      count: template.count,
      weight: template.weight,
      weightUnit: template.weightUnit,
      countUnit: template.countUnit,
      isComplete: false,
      order: (sets.at(-1)?.order ?? -1) + 1,
    });
  }

  function toggleComplete(set: WorkoutSet, isComplete: boolean) {
    // Back to folding by completion, so finishing the last set folds the exercise away
    setToggled((current) => {
      const next = new Map(current);
      next.delete(set.workoutExerciseId);
      return next;
    });
    save(space.update("workoutSets", set.id, { isComplete }));
  }

  if (workout === null && !leaving) return <NotFound />;

  return (
    <Page>
      <PageHeader
        title={workout?.name}
        leading={backButton}
        actions={
          <Menu>
            <MenuTrigger
              render={<Button intent="ghost" size="icon" aria-label="Workout options" />}
            >
              <DotsThreeVerticalIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem intent="danger" onClick={() => save(confirmDelete())}>
                <TrashIcon />
                Delete
              </MenuItem>
            </MenuPopup>
          </Menu>
        }
      >
        {workout && exerciseSets && (
          <div className="flex justify-between gap-4 text-text-muted tabular-nums">
            <p>{formatFullDate(new Date(workout.startTime))}</p>
            <p>
              {formatSetProgress(
                exerciseSets.filter((set) => set.isComplete).length,
                exerciseSets.length,
              )}{" "}
              · {Math.round(totalTonnage(exerciseSets)).toLocaleString()} lbs
            </p>
          </div>
        )}
      </PageHeader>

      {exercises?.length === 0 && (
        <EmptyState
          icon={BarbellIcon}
          title="No exercises yet."
          detail="Tap the plus button to add one."
        />
      )}
      <section className="flex flex-col gap-4">
        {exercises?.map((exercise) => {
          const sets = setsOf(exercise.id);
          const completeSets = sets.filter((s) => s.isComplete).length;
          const isComplete = getCompletion(completeSets, sets.length) === "complete";
          const hasInstructions = withInstructions.has(exercise.exerciseId);

          return (
            <WorkoutExerciseCard
              key={exercise.id}
              exerciseName={exercise.name}
              setCount={sets.length}
              completeSets={completeSets}
              collapsed={toggled.get(exercise.id) ?? isComplete}
              onCollapsedChange={(collapsed) =>
                setToggled((current) => new Map(current).set(exercise.id, collapsed))
              }
              actions={
                <Menu>
                  <MenuTrigger
                    render={
                      <Button intent="ghost" size="icon" aria-label={`${exercise.name} options`} />
                    }
                  >
                    <DotsThreeVerticalIcon />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuItem onClick={() => edit.select(exercise.id)}>
                      <PencilSimpleIcon />
                      Edit sets
                    </MenuItem>
                    {hasInstructions && (
                      <MenuItem onClick={() => info.select(exercise.exerciseId)}>
                        <InfoIcon />
                        Instructions
                      </MenuItem>
                    )}
                    <MenuItem intent="danger" onClick={() => save(confirmRemove(exercise))}>
                      <TrashIcon />
                      Remove
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              }
            >
              {sets.length > 0 && (
                <div className="flex flex-col divide-y divide-border">
                  <SetRowLabels />
                  {sets.map((set, idx) => (
                    <SetRow
                      key={set.id}
                      setId={set.id}
                      setIndex={idx}
                      reps={set.count}
                      weight={set.weight}
                      weightUnit={set.weightUnit}
                      isComplete={set.isComplete}
                      onToggleComplete={(isComplete) => toggleComplete(set, isComplete)}
                    />
                  ))}
                </div>
              )}
              <Button
                intent="ghost"
                size="sm"
                className="-ml-4 self-start"
                onClick={() => save(addSet(exercise))}
              >
                <PlusIcon />
                Add set
              </Button>
            </WorkoutExerciseCard>
          );
        })}
        {/* Phones have this in the toolbar */}
        <Button
          intent="secondary"
          className="self-start max-lg:hidden"
          onClick={() => setAddOpen(true)}
        >
          <PlusIcon />
          Add exercise
        </Button>
      </section>

      <Toolbar>
        <Button intent="secondary" className="flex-1" onClick={() => setAddOpen(true)}>
          <PlusIcon />
          Add exercise
        </Button>
      </Toolbar>

      {edit.item && (
        <EditSetsSheet
          open={edit.open}
          onOpenChange={edit.onOpenChange}
          exerciseName={edit.item.name}
          sets={setsOf(edit.item.id)}
        />
      )}

      {info.item && (
        <InstructionsDrawer
          open={info.open}
          onOpenChange={info.onOpenChange}
          name={info.item.name}
          instructions={info.item.instructions}
        />
      )}

      <AddExerciseSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        exercises={allExercises}
        addedIds={addedIds}
        onAdd={(exercise) => {
          setAddOpen(false);
          save(addExercise(exercise));
        }}
      />
    </Page>
  );
}

function EditSetsSheet({
  open,
  onOpenChange,
  exerciseName,
  sets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exerciseName: string;
  sets: WorkoutSet[];
}) {
  const space = useWorkoutsSpace();

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={exerciseName}
      description="Change units or remove sets."
    >
      {sets.map((set, idx) => (
        <div key={set.id} className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-display text-subhead">Set {idx + 1}</span>
            <span className="text-text-muted">
              {set.count} reps × {set.weight} {set.weightUnit}
            </span>
          </div>
          <WeightUnitSelect
            className="w-28"
            label={`Set ${idx + 1} unit`}
            labelHidden
            value={set.weightUnit}
            onValueChange={(weightUnit) =>
              save(space.update("workoutSets", set.id, { weightUnit }))
            }
          />
          <Button
            intent="ghost-danger"
            size="icon"
            aria-label={`Remove set ${idx + 1}`}
            disabled={sets.length === 1}
            onClick={() => save(space.delete("workoutSets", set.id))}
          >
            <TrashIcon />
          </Button>
        </div>
      ))}
    </Sheet>
  );
}

function AddExerciseSheet({
  open,
  onOpenChange,
  exercises,
  addedIds,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exercises: Exercise[];
  addedIds: Set<ExerciseID>;
  onAdd: (exercise: Exercise) => void;
}) {
  const search = useExerciseSearch(exercises);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Add an exercise">
      <Input
        type="search"
        aria-label="Search exercises"
        placeholder="Search exercises"
        value={search.term}
        onChange={(event) => search.setTerm(event.currentTarget.value)}
      />
      <ul className="divide-y divide-border">
        {search.filteredOptions.map((exercise) => {
          const added = addedIds.has(exercise.id);
          return (
            <li key={exercise.id}>
              <button
                type="button"
                disabled={added}
                className="flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left text-body transition-opacity enabled:active:opacity-60 disabled:cursor-default disabled:text-text-disabled"
                onClick={() => onAdd(exercise)}
              >
                {exercise.name}
                {added && (
                  <CheckCircleIcon
                    size={20}
                    weight="fill"
                    className="shrink-0 text-accent"
                    aria-label="Added"
                  />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

import { InstructionsDrawer } from "../../../../exercises/instructions-drawer.tsx";
import { NotFound } from "../../../../page/not-found.tsx";
import { Page } from "../../../../page/page.tsx";
import { BackButton, PageHeader } from "../../../../page/page-header.tsx";
import { SetRow, SetRowLabels } from "../../../../workouts/set-row.tsx";
import { Sheet } from "../../../../page/sheet.tsx";
import { Toolbar } from "../../../../page/toolbar.tsx";
import { WeightUnitSelect } from "../../../../settings/weight-unit-select.tsx";
import { WorkoutExerciseCard } from "../../../../workouts/workout-exercise-card.tsx";
import {
  addWorkoutExercise,
  deleteWorkout,
  removeWorkoutExercise,
} from "../../../../workouts/workout-mutations.ts";
import { useWorkoutsSpace } from "../../../../db.ts";
import type { Exercise } from "../../../../exercises/exercise-schema.ts";
import type { WorkoutExercise, WorkoutSet } from "../../../../workouts/workout-schema.ts";
import { useLiveQuery } from "@studio/app";
import {
  Button,
  EmptyState,
  Input,
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  useIsDesktop,
} from "@studio/ui";
import { formatFullDate } from "@studio/utils";
import { confirm } from "../../../../page/confirm.ts";
import { useExerciseSearch } from "../../../../exercises/use-exercise-search.ts";
import { useGoBack } from "../../../../page/use-go-back.ts";
import { useSheetSelection } from "../../../../page/use-sheet-selection.ts";
import { totalTonnage } from "../../../../workouts/tonnage.ts";
import { formatSetProgress, getCompletion } from "../../../../workouts/completion.ts";
import { getDefaultWeightUnit } from "../../../../settings/default-weight-unit.ts";
import {
  BarbellIcon,
  CheckCircleIcon,
  DotsThreeVerticalIcon,
  InfoIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { createFileRoute, getRouteApi, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";

// Exercise data is loaded once by the parent /workouts route
const workoutsRoute = getRouteApi("/_app/_home/workouts");

export const Route = createFileRoute("/_app/_home/workouts/$workoutId")({
  // On desktop one workout replaces another in place; start each from a clean slate
  remountDeps: ({ params }) => params,
  component: WorkoutDetail,
});

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

function WorkoutDetail() {
  const { workoutId } = Route.useParams();
  const { allExercises } = workoutsRoute.useLoaderData();
  const space = useWorkoutsSpace();
  const goBack = useGoBack("/");
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();

  const [addOpen, setAddOpen] = useState(false);
  // Exercises the user folded or unfolded; the rest fold once every set is done
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Deleting pops back; until then, the emptied page isn't "not found"
  const [deleting, setDeleting] = useState(false);

  const stored = useLiveQuery(
    space,
    async (tx) => ({
      workout: (await tx.get("workouts", workoutId)) ?? null,
      exercises: (
        await tx.query("workoutExercises", {
          filter: (q) => q.eq("workoutId", workoutId),
          orderBy: { field: "order" },
        })
      ).data,
      sets: (
        await tx.query("workoutSets", {
          filter: (q) => q.eq("workoutId", workoutId),
          orderBy: { field: "order" },
        })
      ).data,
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
    const groups = new Map<string, WorkoutSet[]>();
    for (const set of exerciseSets ?? []) {
      groups.set(set.workoutExerciseId, [...(groups.get(set.workoutExerciseId) ?? []), set]);
    }
    return groups;
  }, [exerciseSets]);
  const setsOf = (workoutExerciseId: string) => setsByExercise.get(workoutExerciseId) ?? [];
  const withInstructions = useMemo(
    () => new Set(allExercises.filter((e) => e.instructions.length > 0).map((e) => e.id)),
    [allExercises],
  );
  const addedIds = useMemo(() => new Set(exercises?.map((e) => e.exerciseId)), [exercises]);
  const edit = useSheetSelection((id) => exercises?.find((e) => e.id === id));
  // Keyed by catalog id
  const info = useSheetSelection((id) => allExercises.find((e) => e.id === id));

  async function confirmDelete() {
    const confirmed = await confirm("This action cannot be reverted. Are you sure?", {
      title: "Delete workout",
      okLabel: "Delete",
    });

    if (confirmed) {
      setDeleting(true);
      await deleteWorkout(space, workoutId);
      // On desktop the entry behind may be another workout opened from the timeline,
      // not the timeline itself, so return to Home directly
      if (isDesktop) void navigate({ to: "/", replace: true });
      else goBack();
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

    if (confirmed) await removeWorkoutExercise(space, exercise.id);
  }

  async function addSet(exercise: WorkoutExercise) {
    const sets = setsOf(exercise.id);
    // A new set copies the exercise's first set, so a lifter only adjusts what changed
    const template: Pick<WorkoutSet, "count" | "weight" | "weightUnit" | "countUnit"> = sets[0] ?? {
      count: 10,
      weight: 40,
      weightUnit: getDefaultWeightUnit(),
      countUnit: "reps",
    };

    await space.insert("workoutSets", {
      id: crypto.randomUUID(),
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
    setToggled((current) => withoutKey(current, set.workoutExerciseId));
    void space.update("workoutSets", set.id, { isComplete });
  }

  if (workout === null && !deleting) return <NotFound />;

  return (
    <Page>
      <PageHeader
        title={workout?.name}
        // On desktop the timeline is beside it, so there's nothing to go back to
        leading={isDesktop ? undefined : <BackButton fallbackHref="/" />}
        actions={
          <Menu>
            <MenuTrigger
              render={<Button intent="ghost" size="icon" aria-label="Workout options" />}
            >
              <DotsThreeVerticalIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem intent="danger" onClick={confirmDelete}>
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
              collapsed={toggled[exercise.id] ?? isComplete}
              onCollapsedChange={(collapsed) =>
                setToggled((current) => ({ ...current, [exercise.id]: collapsed }))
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
                    <MenuItem intent="danger" onClick={() => void confirmRemove(exercise)}>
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
                      setIndex={idx}
                      reps={set.count}
                      weight={set.weight}
                      weightUnit={set.weightUnit}
                      isComplete={set.isComplete}
                      onToggleComplete={(isComplete) => toggleComplete(set, isComplete)}
                      onRepsChange={(count) => space.update("workoutSets", set.id, { count })}
                      onWeightChange={(weight) => space.update("workoutSets", set.id, { weight })}
                    />
                  ))}
                </div>
              )}
              <Button
                intent="ghost"
                size="sm"
                className="-ml-4 self-start"
                onClick={() => addSet(exercise)}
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
          void addExercise(exercise);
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
            onValueChange={(weightUnit) => space.update("workoutSets", set.id, { weightUnit })}
          />
          <Button
            intent="ghost-danger"
            size="icon"
            aria-label={`Remove set ${idx + 1}`}
            disabled={sets.length === 1}
            onClick={() => space.delete("workoutSets", set.id)}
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
  addedIds: Set<string>;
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

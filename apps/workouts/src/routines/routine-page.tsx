import { ExerciseCatalogSheet } from "./exercise-catalog-sheet";
import { ExerciseDrawer } from "./exercise-drawer";
import { RoutineHistorySheet } from "./routine-history-sheet";
import { SortableExerciseList } from "./sortable-exercise-list";
import { Toolbar } from "../page/toolbar";
import { useWorkoutsSpace } from "../db";
import { deleteRoutine, removeRoutineExercise, reorderRoutineExercises } from "./routine-mutations";
import { newRoutineExerciseID } from "./routine-schema";
import type { RoutineExercise, RoutineExerciseID, RoutineID } from "./routine-schema";
import type { ExerciseData } from "../exercises/exercise-data";
import type { ExerciseID } from "../exercises/exercise-schema";
import { NotFound, Page, PageHeader, save, useLeaveDetail, useLiveQuery } from "@studio/app";
import {
  Button,
  EmptyState,
  InputDialog,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "@studio/ui";
import { confirm } from "../page/confirm";
import { useSheetSelection } from "../page/use-sheet-selection";
import { useStartWorkout } from "../workouts/use-start-workout";
import { arrayMove } from "@dnd-kit/sortable";
import { getDefaultWeightUnit } from "../settings/default-weight-unit";
import { DEFAULT_SET } from "../set-units";
import {
  ArrowRightIcon,
  BarbellIcon,
  ClockCounterClockwiseIcon,
  DotsThreeVerticalIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

/** The sheets and dialog the page opens, one at a time. */
type Overlay = "none" | "rename" | "add" | "history";

/** One routine's exercises, in the order a workout started from it runs them. On desktop it opens beside the library. */
export function RoutinePage({
  routineId,
  add,
  allExercises,
  allMuscles,
  allEquipment,
}: ExerciseData & {
  routineId: RoutineID;
  /** Open the catalog straight away, e.g. right after creating a routine */
  add?: boolean;
}) {
  const space = useWorkoutsSpace();
  const navigate = useNavigate();
  const { leave, leaving, backButton } = useLeaveDetail("/library");
  const start = useStartWorkout();

  const [overlay, setOverlay] = useState<Overlay>(add ? "add" : "none");
  const closeOverlay = (open: boolean) => {
    if (!open) setOverlay("none");
  };

  // The catalog opens once, on arrival. Dropping the flag from this history entry keeps
  // a later return to it (popping back from a started workout, say) from reopening it.
  useEffect(() => {
    if (add) {
      void navigate({
        to: "/routines/$routineId",
        params: { routineId },
        search: {},
        replace: true,
      });
    }
  }, [add, navigate, routineId]);

  const stored = useLiveQuery(
    space,
    async (tx) => ({
      routine: (await tx.get("routines", routineId)) ?? null,
      exercises: await tx.query("routineExercises", {
        where: { routineId },
        orderBy: { field: "order" },
      }),
    }),
    [routineId],
  );
  // undefined while loading, null once it's gone (e.g. reached by swiping forward after a delete)
  const routine = stored?.routine;
  const storedExercises = stored?.exercises;

  // A drop shows its new order straight away, until the live query catches up with the write
  const [reordered, setReordered] = useState<{
    from: RoutineExercise[];
    to: RoutineExercise[];
  } | null>(null);
  const routineExercises =
    reordered && reordered.from === storedExercises ? reordered.to : storedExercises;

  const catalogIds = useMemo(
    () => new Set(routineExercises?.map((e) => e.exerciseId)),
    [routineExercises],
  );

  const drawer = useSheetSelection((id: RoutineExerciseID) =>
    routineExercises?.find((e) => e.id === id),
  );
  const selected = drawer.item;

  async function confirmDelete() {
    const confirmed = await confirm("This action cannot be reverted. Are you sure?", {
      title: "Delete routine",
      okLabel: "Delete",
    });

    if (confirmed) {
      leave();
      await deleteRoutine(space, routineId);
    }
  }

  function addExercise(exerciseId: ExerciseID) {
    const exercise = allExercises.find((e) => e.id === exerciseId);
    if (!exercise) return;

    // After the current last exercise, even if earlier ones were removed
    const lastOrder = Math.max(-1, ...(routineExercises?.map((e) => e.order) ?? []));

    save(
      space.insert("routineExercises", {
        id: newRoutineExerciseID(),
        name: exercise.name,
        routineId,
        exerciseId: exercise.id,
        ...DEFAULT_SET,
        sets: 3,
        order: lastOrder + 1,
        weightUnit: getDefaultWeightUnit(),
      }),
    );
  }

  function removeExercise(exerciseId: ExerciseID) {
    save(removeRoutineExercise(space, routineId, exerciseId));
  }

  function move(from: number, to: number) {
    if (!storedExercises || !routineExercises) return;
    const next = arrayMove(routineExercises, from, to);
    setReordered({ from: storedExercises, to: next });
    save(
      reorderRoutineExercises(
        space,
        next.map((exercise) => exercise.id),
      ),
    );
  }

  if (routine === null && !leaving) return <NotFound />;

  return (
    <Page>
      {routine && (
        <PageHeader
          title={routine.name}
          leading={backButton}
          actions={
            // Phones keep the main actions in the toolbar, desktop in the header
            <>
              <Menu>
                <MenuTrigger
                  render={<Button intent="ghost" size="icon" aria-label="Routine options" />}
                >
                  <DotsThreeVerticalIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => setOverlay("rename")}>
                    <PencilSimpleIcon />
                    Rename
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem intent="danger" onClick={() => save(confirmDelete())}>
                    <TrashIcon />
                    Delete
                  </MenuItem>
                </MenuPopup>
              </Menu>
              <Button
                intent="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Routine history"
                onClick={() => setOverlay("history")}
              >
                <ClockCounterClockwiseIcon />
              </Button>
              <Button
                intent="secondary"
                className="max-lg:hidden"
                onClick={() => setOverlay("history")}
              >
                <ClockCounterClockwiseIcon />
                History
              </Button>
              <Button className="max-lg:hidden" onClick={() => save(start(routineId))}>
                Start workout
                <ArrowRightIcon />
              </Button>
            </>
          }
        />
      )}

      {routineExercises && (
        <section className="flex flex-col gap-3">
          {routineExercises.length === 0 ? (
            <EmptyState
              icon={BarbellIcon}
              title="No exercises yet."
              detail="Add some to build this routine."
            />
          ) : (
            <SortableExerciseList
              exercises={routineExercises}
              onMove={move}
              onSelect={drawer.select}
            />
          )}
          <Button
            intent="secondary"
            className="self-start max-lg:hidden"
            onClick={() => setOverlay("add")}
          >
            <PlusIcon />
            Add exercises
          </Button>
        </section>
      )}

      {selected && (
        <ExerciseDrawer
          key={selected.id}
          open={drawer.open}
          onOpenChange={drawer.onOpenChange}
          exercise={selected}
          instructions={allExercises.find((e) => e.id === selected.exerciseId)?.instructions}
          onChange={(changes) => save(space.update("routineExercises", selected.id, changes))}
          onRemove={() => {
            drawer.onOpenChange(false);
            save(space.delete("routineExercises", selected.id));
          }}
        />
      )}

      <ExerciseCatalogSheet
        open={overlay === "add"}
        onOpenChange={closeOverlay}
        exercises={allExercises}
        muscles={allMuscles}
        equipment={allEquipment}
        selectedIds={catalogIds}
        onAdd={addExercise}
        onRemove={removeExercise}
      />

      <RoutineHistorySheet
        open={overlay === "history"}
        onOpenChange={closeOverlay}
        routineId={routineId}
      />

      <InputDialog
        open={overlay === "rename"}
        onOpenChange={closeOverlay}
        title="Rename routine"
        submitText="Save"
        defaultValue={routine?.name}
        onSubmit={(name) => save(space.update("routines", routineId, { name }))}
      />

      <Toolbar>
        <Button intent="secondary" className="flex-1" onClick={() => setOverlay("add")}>
          <PlusIcon />
          Add exercises
        </Button>
        <Button className="flex-1" onClick={() => save(start(routineId))}>
          Start workout
          <ArrowRightIcon />
        </Button>
      </Toolbar>
    </Page>
  );
}

import { NavigationMonitor } from "$lib/assets";
import {
  EmptyMessage,
  ExerciseCatalogSheet,
  ExerciseDrawer,
  InputDialog,
  NotFound,
  Page,
  PageHeader,
  SortableExerciseList,
  Toolbar,
} from "$lib/components";
import { db, deleteRoutine, startWorkout } from "$lib/db";
import type { RoutineExercise } from "$lib/db";
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@studio/ui";
import { confirm, useGoBack } from "$lib/state";
import { arraymove, getDefaultWeightUnit } from "$lib/utils";
import {
  ArrowRightIcon,
  ClockCounterClockwiseIcon,
  DotsThreeCircleIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { createFileRoute, getRouteApi, useNavigate } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useRef, useState } from "react";

type Search = {
  /** Open the catalog straight away, e.g. right after creating a routine */
  add?: boolean;
};

// Exercise data is loaded once by the parent /routines/$routineId route
const routineRoute = getRouteApi("/routines/$routineId");

export const Route = createFileRoute("/routines/$routineId/")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    add: search.add === true || search.add === "true" ? true : undefined,
  }),
  component: RoutineDetail,
});

function RoutineDetail() {
  const { routineId } = Route.useParams();
  const { add } = Route.useSearch();
  const { allExercises, allMuscles, allEquipment } = routineRoute.useLoaderData();
  const navigate = useNavigate();
  const goBack = useGoBack("/library");

  const [showRename, setShowRename] = useState(false);
  const [addOpen, setAddOpen] = useState(add ?? false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Deleting pops back to the list; until then, the emptied page isn't "not found"
  const [deleting, setDeleting] = useState(false);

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

  // undefined while loading, null once it's gone (e.g. reached by swiping forward after a delete)
  const routine = useLiveQuery(async () => (await db.routines.get(routineId)) ?? null, [routineId]);
  const storedExercises = useLiveQuery(
    () => db.routineExercises.where("routineId").equals(routineId).sortBy("order"),
    [routineId],
  );

  // A drop shows its new order straight away, until the live query catches up with the write
  const [reordered, setReordered] = useState<{
    from: RoutineExercise[];
    to: RoutineExercise[];
  } | null>(null);
  const routineExercises =
    reordered && reordered.from === storedExercises ? reordered.to : storedExercises;

  const catalogIds = useMemo(
    () => routineExercises?.map((e) => e.exerciseId) ?? [],
    [routineExercises],
  );

  // Kept after close, and after removal, so the drawer can animate out
  const found = routineExercises?.find((e) => e.id === selectedId);
  const [lastSelected, setLastSelected] = useState(found);
  if (found && found !== lastSelected) setLastSelected(found);
  const selected = found ?? lastSelected;

  async function confirmDelete() {
    const confirmed = await confirm("This action cannot be reverted. Are you sure?", {
      title: "Delete routine",
      okLabel: "Delete",
    });

    if (confirmed) {
      setDeleting(true);
      await deleteRoutine(routineId);
      goBack();
    }
  }

  // A second tap before navigation lands would start a duplicate workout
  const starting = useRef(false);

  async function start() {
    if (starting.current) return;
    starting.current = true;
    let workoutId: string;
    try {
      workoutId = await startWorkout(routineId);
    } finally {
      starting.current = false;
    }
    void navigate({ to: "/workouts/$workoutId", params: { workoutId } });
  }

  function addExercise(exerciseId: string) {
    const exercise = allExercises.find((e) => e.id === exerciseId);
    if (!exercise) return;

    // After the current last exercise, even if earlier ones were removed
    const lastOrder = Math.max(-1, ...(routineExercises?.map((e) => e.order) ?? []));

    void db.routineExercises.add({
      name: exercise.name,
      routineId,
      exerciseId: exercise.id,
      weight: 40,
      sets: 3,
      count: 10,
      order: lastOrder + 1,
      weightUnit: getDefaultWeightUnit(),
      countUnit: "reps",
    });
  }

  function removeExercise(exerciseId: string) {
    void db.routineExercises.where({ routineId, exerciseId }).delete();
  }

  async function move(from: number, to: number) {
    if (!storedExercises || !routineExercises) return;
    const next = [...routineExercises];
    arraymove(next, from, to);
    setReordered({ from: storedExercises, to: next });

    // Renumber everything, so older routines with gaps or ties end up in order
    await db.routineExercises.bulkUpdate(
      next.map((exercise, i) => ({ key: exercise.id, changes: { order: i } })),
    );
  }

  if (routine === null && !deleting) return <NotFound />;

  return (
    <Page>
      {routine && (
        <PageHeader
          title={routine.name}
          backHref="/library"
          actions={
            <>
              <Button
                intent="ghost"
                size="icon"
                aria-label="Routine history"
                onClick={() =>
                  navigate({ to: "/routines/$routineId/history", params: { routineId } })
                }
              >
                <ClockCounterClockwiseIcon />
              </Button>
              <Menu>
                <MenuTrigger
                  render={<Button intent="ghost" size="icon" aria-label="Routine options" />}
                >
                  <DotsThreeCircleIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => setShowRename(true)}>
                    <PencilSimpleIcon />
                    Rename
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem intent="danger" onClick={confirmDelete}>
                    <TrashIcon />
                    Delete
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </>
          }
        />
      )}

      {routineExercises && (
        <section className="flex flex-col gap-3">
          {routineExercises.length === 0 ? (
            <>
              <EmptyMessage header="No exercises yet." message="Add some to build this routine." />
              <NavigationMonitor />
            </>
          ) : (
            <SortableExerciseList
              exercises={routineExercises}
              onMove={move}
              onSelect={(id) => {
                setSelectedId(id);
                setDrawerOpen(true);
              }}
            />
          )}
        </section>
      )}

      {selected && (
        <ExerciseDrawer
          key={selected.id}
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          name={selected.name}
          instructions={allExercises.find((e) => e.id === selected.exerciseId)?.instructions}
          defaultWeight={selected.weight}
          weightUnit={selected.weightUnit}
          sets={selected.sets}
          reps={selected.count}
          onWeightChange={(weight) => db.routineExercises.update(selected.id, { weight })}
          onWeightUnitChange={(weightUnit) =>
            db.routineExercises.update(selected.id, { weightUnit })
          }
          onSetsChange={(sets) => db.routineExercises.update(selected.id, { sets })}
          onRepsChange={(count) => db.routineExercises.update(selected.id, { count })}
          onRemove={() => {
            setDrawerOpen(false);
            void db.routineExercises.delete(selected.id);
          }}
        />
      )}

      <ExerciseCatalogSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        exercises={allExercises}
        muscles={allMuscles}
        equipment={allEquipment}
        selectedIds={catalogIds}
        onAdd={addExercise}
        onRemove={removeExercise}
      />

      <InputDialog
        open={showRename}
        onOpenChange={setShowRename}
        title="Rename routine"
        submitText="Save"
        defaultValue={routine?.name}
        onSubmit={(name) => {
          if (name) void db.routines.update(routineId, { name });
        }}
      />

      <Toolbar>
        <Button intent="secondary" className="flex-1" onClick={() => setAddOpen(true)}>
          <PlusIcon />
          Add exercises
        </Button>
        <Button className="flex-1" onClick={start}>
          Start workout
          <ArrowRightIcon />
        </Button>
      </Toolbar>
    </Page>
  );
}

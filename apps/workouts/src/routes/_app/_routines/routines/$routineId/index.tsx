import { ExerciseCatalogSheet } from "../../../../../routines/exercise-catalog-sheet.tsx";
import { ExerciseDrawer } from "../../../../../routines/exercise-drawer.tsx";
import { RoutineHistorySheet } from "../../../../../routines/routine-history-sheet.tsx";
import { InputDialog } from "../../../../../page/input-dialog.tsx";
import { NotFound } from "../../../../../page/not-found.tsx";
import { Page } from "../../../../../page/page.tsx";
import { BackButton, PageHeader } from "../../../../../page/page-header.tsx";
import { SortableExerciseList } from "../../../../../routines/sortable-exercise-list.tsx";
import { Toolbar } from "../../../../../page/toolbar.tsx";
import { useWorkoutsSpace } from "../../../../../db.ts";
import {
  deleteRoutine,
  removeRoutineExercise,
  reorderRoutineExercises,
} from "../../../../../routines/routine-mutations.ts";
import type { RoutineExercise } from "../../../../../routines/routine-schema.ts";
import { useLiveQuery } from "@studio/app";
import {
  Button,
  EmptyState,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "@studio/ui";
import { confirm } from "../../../../../page/confirm.ts";
import { useGoBack } from "../../../../../page/use-go-back.ts";
import { useIsDesktop } from "../../../../../page/use-is-desktop.ts";
import { useSheetSelection } from "../../../../../page/use-sheet-selection.ts";
import { useStartWorkout } from "../../../../../workouts/use-start-workout.ts";
import { arraymove } from "../../../../../routines/array.ts";
import { getDefaultWeightUnit } from "../../../../../settings/default-weight-unit.ts";
import {
  ArrowRightIcon,
  BarbellIcon,
  ClockCounterClockwiseIcon,
  DotsThreeVerticalIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { createFileRoute, getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

type Search = {
  /** Open the catalog straight away, e.g. right after creating a routine */
  add?: boolean;
};

// Exercise data is loaded once by the parent /routines/$routineId route
const routineRoute = getRouteApi("/_app/_routines/routines/$routineId");

export const Route = createFileRoute("/_app/_routines/routines/$routineId/")({
  // On desktop one routine replaces another in place; start each from a clean slate
  remountDeps: ({ params }) => params,
  validateSearch: (search: Record<string, unknown>): Search => ({
    add: search.add === true || search.add === "true" ? true : undefined,
  }),
  component: RoutineDetail,
});

function RoutineDetail() {
  const { routineId } = Route.useParams();
  const { add } = Route.useSearch();
  const { allExercises, allMuscles, allEquipment } = routineRoute.useLoaderData();
  const space = useWorkoutsSpace();
  const navigate = useNavigate();
  const goBack = useGoBack("/library");
  const isDesktop = useIsDesktop();
  const start = useStartWorkout();

  const [showRename, setShowRename] = useState(false);
  const [addOpen, setAddOpen] = useState(add ?? false);
  const [historyOpen, setHistoryOpen] = useState(false);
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

  const stored = useLiveQuery(
    space,
    async (tx) => ({
      routine: (await tx.get("routines", routineId)) ?? null,
      exercises: (
        await tx.query("routineExercises", {
          filter: (q) => q.eq("routineId", routineId),
          orderBy: { field: "order" },
        })
      ).data,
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
    () => routineExercises?.map((e) => e.exerciseId) ?? [],
    [routineExercises],
  );

  const drawer = useSheetSelection((id) => routineExercises?.find((e) => e.id === id));
  const selected = drawer.item;

  async function confirmDelete() {
    const confirmed = await confirm("This action cannot be reverted. Are you sure?", {
      title: "Delete routine",
      okLabel: "Delete",
    });

    if (confirmed) {
      setDeleting(true);
      await deleteRoutine(space, routineId);
      // On desktop the entry behind may be another routine opened from the list,
      // not the list itself, so return to it directly
      if (isDesktop) void navigate({ to: "/library", replace: true });
      else goBack();
    }
  }

  function addExercise(exerciseId: string) {
    const exercise = allExercises.find((e) => e.id === exerciseId);
    if (!exercise) return;

    // After the current last exercise, even if earlier ones were removed
    const lastOrder = Math.max(-1, ...(routineExercises?.map((e) => e.order) ?? []));

    void space.insert("routineExercises", {
      id: crypto.randomUUID(),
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
    void removeRoutineExercise(space, routineId, exerciseId);
  }

  async function move(from: number, to: number) {
    if (!storedExercises || !routineExercises) return;
    const next = [...routineExercises];
    arraymove(next, from, to);
    setReordered({ from: storedExercises, to: next });

    await reorderRoutineExercises(
      space,
      next.map((exercise) => exercise.id),
    );
  }

  if (routine === null && !deleting) return <NotFound />;

  return (
    <Page>
      {routine && (
        <PageHeader
          title={routine.name}
          // On desktop the list is beside it, so there's nothing to go back to
          leading={isDesktop ? undefined : <BackButton fallbackHref="/library" />}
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
              <Button
                intent="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Routine history"
                onClick={() => setHistoryOpen(true)}
              >
                <ClockCounterClockwiseIcon />
              </Button>
              <Button
                intent="secondary"
                className="max-lg:hidden"
                onClick={() => setHistoryOpen(true)}
              >
                <ClockCounterClockwiseIcon />
                History
              </Button>
              <Button className="max-lg:hidden" onClick={() => void start(routineId)}>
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
            onClick={() => setAddOpen(true)}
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
          name={selected.name}
          instructions={allExercises.find((e) => e.id === selected.exerciseId)?.instructions}
          defaultWeight={selected.weight}
          weightUnit={selected.weightUnit}
          sets={selected.sets}
          reps={selected.count}
          onWeightChange={(weight) => space.update("routineExercises", selected.id, { weight })}
          onWeightUnitChange={(weightUnit) =>
            space.update("routineExercises", selected.id, { weightUnit })
          }
          onSetsChange={(sets) => space.update("routineExercises", selected.id, { sets })}
          onRepsChange={(count) => space.update("routineExercises", selected.id, { count })}
          onRemove={() => {
            drawer.onOpenChange(false);
            void space.delete("routineExercises", selected.id);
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

      <RoutineHistorySheet open={historyOpen} onOpenChange={setHistoryOpen} routineId={routineId} />

      <InputDialog
        open={showRename}
        onOpenChange={setShowRename}
        title="Rename routine"
        submitText="Save"
        defaultValue={routine?.name}
        onSubmit={(name) => {
          if (name) void space.update("routines", routineId, { name });
        }}
      />

      <Toolbar>
        <Button intent="secondary" className="flex-1" onClick={() => setAddOpen(true)}>
          <PlusIcon />
          Add exercises
        </Button>
        <Button className="flex-1" onClick={() => void start(routineId)}>
          Start workout
          <ArrowRightIcon />
        </Button>
      </Toolbar>
    </Page>
  );
}

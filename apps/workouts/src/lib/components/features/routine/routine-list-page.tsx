import { EmptyMessage } from "$lib/components/shared/empty-message";
import { InputDialog } from "$lib/components/shared/input-dialog";
import { Page } from "$lib/components/page/page";
import { PageHeader } from "$lib/components/page/page-header";
import { RoutineCard } from "$lib/components/features/routine/routine-card";
import { useLiveData, useWorkoutsSpace } from "$lib/db/db";
import { readRoutinesInfo } from "$lib/db/queries/routines";
import { Button } from "@studio/ui";
import { PlusIcon } from "@phosphor-icons/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

/** Routines: every routine in the library. On desktop it's the list beside the open routine. */
export function RoutineListPage() {
  const space = useWorkoutsSpace();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);

  const routines = useLiveData(readRoutinesInfo, []);

  async function createRoutine(name: string) {
    if (!name) return;
    const newId = crypto.randomUUID();
    await space.insert("routines", { id: newId, name, createdAt: new Date().toISOString() });
    void navigate({
      to: "/routines/$routineId",
      params: { routineId: newId },
      search: { add: true },
    });
  }

  return (
    <Page>
      <PageHeader
        title="Routines"
        actions={
          <Button
            intent="ghost"
            size="icon"
            aria-label="Create a routine"
            onClick={() => setShowCreate(true)}
          >
            <PlusIcon />
          </Button>
        }
      />
      <section className="flex flex-col gap-4">
        {routines?.length === 0 ? (
          <EmptyMessage header="No routines yet." message="Tap the plus button to add one." />
        ) : (
          routines?.map((routine) => (
            <RoutineCard
              key={routine.id}
              render={<Link to="/routines/$routineId" params={{ routineId: routine.id }} />}
              name={routine.name}
              exercises={routine.exercises}
            />
          ))
        )}
      </section>

      <InputDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        title="Create a routine"
        submitText="Create"
        placeholder="e.g. Upper body"
        onSubmit={createRoutine}
      />
    </Page>
  );
}

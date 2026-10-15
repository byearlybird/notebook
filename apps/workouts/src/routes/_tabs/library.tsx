import { SportsJogging } from "$lib/assets/SportsJogging";
import { EmptyMessage } from "$lib/components/shared/EmptyMessage";
import { InputDialog } from "$lib/components/shared/InputDialog";
import { Page } from "$lib/components/page/Page";
import { PageHeader } from "$lib/components/page/PageHeader";
import { RoutineCard } from "$lib/components/features/routine/RoutineCard";
import { db } from "$lib/db/db";
import { getRoutinesInfo } from "$lib/db/queries/routines";
import { Button } from "@studio/ui";
import { PlusIcon } from "@phosphor-icons/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";

export const Route = createFileRoute("/_tabs/library")({
  component: Library,
});

function Library() {
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);

  const routines = useLiveQuery(() => getRoutinesInfo());

  async function createRoutine(name: string) {
    if (!name) return;
    const newId = await db.routines.add({ name });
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
          <>
            <EmptyMessage header="No routines yet." message="Tap the plus button to add one." />
            <SportsJogging />
          </>
        ) : (
          routines?.map((routine) => (
            <Link
              key={routine.id}
              to="/routines/$routineId"
              params={{ routineId: routine.id }}
              className="group"
            >
              <RoutineCard name={routine.name} exercises={routine.exercises} />
            </Link>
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

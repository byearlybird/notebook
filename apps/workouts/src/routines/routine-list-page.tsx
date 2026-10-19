import { EmptyMessage } from "../page/empty-message.tsx";
import { InputDialog } from "../page/input-dialog.tsx";
import { Page } from "../page/page.tsx";
import { PageHeader } from "../page/page-header.tsx";
import { RoutineCard } from "./routine-card.tsx";
import { useWorkoutsSpace } from "../db.ts";
import { readRoutinesInfo } from "./routine-queries.ts";
import { useLiveQuery } from "@studio/app";
import { Button } from "@studio/ui";
import { PlusIcon } from "@phosphor-icons/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

/** Routines: every routine in the library. On desktop it's the list beside the open routine. */
export function RoutineListPage() {
  const space = useWorkoutsSpace();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);

  const routines = useLiveQuery(space, readRoutinesInfo, []);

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

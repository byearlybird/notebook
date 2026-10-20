import { InputDialog } from "../page/input-dialog.tsx";
import { Page } from "../page/page.tsx";
import { PageHeader } from "../page/page-header.tsx";
import { RoutineRow } from "./routine-row.tsx";
import { useWorkoutsSpace } from "../db.ts";
import { readRoutinesInfo } from "./routine-queries.ts";
import { useLiveQuery } from "@studio/app";
import { Button, EmptyState } from "@studio/ui";
import { PlusIcon, StackIcon } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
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
      {routines?.length === 0 ? (
        <EmptyState
          icon={StackIcon}
          title="No routines yet."
          detail="Tap the plus button to add one."
        />
      ) : (
        <ul className="flex flex-col">
          {routines?.map((routine) => (
            <li key={routine.id}>
              <RoutineRow
                routineId={routine.id}
                name={routine.name}
                exercises={routine.exercises}
              />
            </li>
          ))}
        </ul>
      )}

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

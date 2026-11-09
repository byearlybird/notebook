import { StackIcon, PlusIcon } from "@phosphor-icons/react";
import { RoutineRow } from "./routine-row";
import { useWorkoutsSpace } from "../db";
import { readRoutinesInfo } from "./routine-queries";
import { Page, PageCover, save, useLiveQuery } from "@studio/app";
import { Button, EmptyState, InputDialog } from "@studio/ui";
import { SettingsButton } from "../settings/settings-button";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

/** Routines: every routine in the library. On desktop it's the list beside the open routine. */
export function RoutineListPage() {
  const space = useWorkoutsSpace();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);

  const routines = useLiveQuery(space, readRoutinesInfo, []);

  async function createRoutine(name: string) {
    const routine = await space.insert("routines", { name });
    void navigate({
      to: "/routines/$routineId",
      params: { routineId: routine.id },
      search: { add: true },
    });
  }

  return (
    <Page
      cover={
        <PageCover
          title="Routines"
          actions={
            <>
              <SettingsButton />
              <Button
                intent="ghost"
                size="icon"
                aria-label="Create a routine"
                onClick={() => setShowCreate(true)}
              >
                <PlusIcon />
              </Button>
            </>
          }
        />
      }
    >
      {routines?.length === 0 ? (
        <EmptyState
          icon={StackIcon}
          title="No routines yet."
          detail="Add one with the plus button."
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
        finalFocus={false}
        onSubmit={(name) => save(createRoutine(name))}
      />
    </Page>
  );
}

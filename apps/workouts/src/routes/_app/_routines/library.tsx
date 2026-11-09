import { StackIcon } from "@phosphor-icons/react";
import { EmptyState } from "@studio/ui";
import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@studio/app";

export const Route = createFileRoute("/_app/_routines/library")({
  component: NoRoutineOpen,
});

/** Beside the list on desktop; phones show the list alone instead. */
function NoRoutineOpen() {
  return (
    <Page>
      <EmptyState
        icon={StackIcon}
        title="No routine open."
        detail="Pick one from the list to edit it."
      />
    </Page>
  );
}

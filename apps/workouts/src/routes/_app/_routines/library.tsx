import { Page } from "../../../page/page.tsx";
import { EmptyState } from "@studio/ui";
import { StackIcon } from "@phosphor-icons/react";
import { createFileRoute } from "@tanstack/react-router";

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

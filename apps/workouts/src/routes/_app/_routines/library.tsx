import { Page } from "$lib/components/page/page";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_routines/library")({
  component: NoRoutineOpen,
});

/** Beside the list on desktop; phones show the list alone instead. */
function NoRoutineOpen() {
  return (
    <Page className="justify-center text-center">
      <div className="flex flex-col gap-1">
        <p className="font-display text-subhead text-text">No routine open.</p>
        <p className="text-text-muted">Pick one from the list to edit it.</p>
      </div>
    </Page>
  );
}

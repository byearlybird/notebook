import { Page } from "../../../page/page.tsx";
import { EmptyState } from "@studio/ui";
import { BarbellIcon } from "@phosphor-icons/react";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_home/")({
  component: NoWorkoutOpen,
});

/** Beside the timeline on desktop; phones show the timeline alone instead. */
function NoWorkoutOpen() {
  return (
    <Page>
      <EmptyState
        icon={BarbellIcon}
        title="No workout open."
        detail="Pick one from the timeline to log it."
      />
    </Page>
  );
}

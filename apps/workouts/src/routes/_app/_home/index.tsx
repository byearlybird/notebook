import { WeightTildeIcon } from "lucide-react";
import { EmptyState } from "@studio/ui";
import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@studio/app";

export const Route = createFileRoute("/_app/_home/")({
  component: NoWorkoutOpen,
});

/** Beside the timeline on desktop; phones show the timeline alone instead. */
function NoWorkoutOpen() {
  return (
    <Page>
      <EmptyState
        icon={WeightTildeIcon}
        title="No workout open."
        detail="Pick one from the timeline to log it."
      />
    </Page>
  );
}

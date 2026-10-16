import { Page } from "$lib/components/page/page";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_home/")({
  component: NoWorkoutOpen,
});

/** Beside the timeline on desktop; phones show the timeline alone instead. */
function NoWorkoutOpen() {
  return (
    <Page className="justify-center text-center">
      <div className="flex flex-col gap-1">
        <p className="font-display text-subhead text-text">No workout open.</p>
        <p className="text-text-muted">Pick one from the timeline to log it.</p>
      </div>
    </Page>
  );
}

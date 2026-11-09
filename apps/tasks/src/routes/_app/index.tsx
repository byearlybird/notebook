import { ListChecksIcon } from "@phosphor-icons/react";
import { Page } from "@studio/app";
import { EmptyState } from "@studio/ui";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/")({
  component: NoListOpen,
});

/** Beside the lists on desktop; phones show the lists alone instead. */
function NoListOpen() {
  return (
    <Page>
      <EmptyState
        icon={ListChecksIcon}
        title="No list open."
        detail="Pick one from the sidebar, or start a project with the plus button."
      />
    </Page>
  );
}

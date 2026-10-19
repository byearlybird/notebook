import { createFileRoute } from "@tanstack/react-router";
import { Page } from "../../page/page.tsx";

export const Route = createFileRoute("/_list/")({
  component: NoRecipeOpen,
});

/** Beside the list on desktop; phones show the list alone instead. */
function NoRecipeOpen() {
  return (
    <Page className="justify-center text-center">
      <div className="flex flex-col gap-1">
        <p className="font-display text-subhead">No recipe open.</p>
        <p className="text-text-muted">Pick one from the list, or add one with the plus button.</p>
      </div>
    </Page>
  );
}

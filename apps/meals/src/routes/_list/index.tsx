import { CookingPotIcon } from "@phosphor-icons/react";
import { EmptyState } from "@studio/ui";
import { createFileRoute } from "@tanstack/react-router";
import { Page } from "../../page/page.tsx";

export const Route = createFileRoute("/_list/")({
  component: NoRecipeOpen,
});

/** Beside the list on desktop; phones show the list alone instead. */
function NoRecipeOpen() {
  return (
    <Page>
      <EmptyState
        icon={CookingPotIcon}
        title="No recipe open."
        detail="Pick one from the list, or add one with the plus button."
      />
    </Page>
  );
}

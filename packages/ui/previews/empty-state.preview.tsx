import { CookingPotIcon } from "@phosphor-icons/react";
import { EmptyState } from "@studio/ui";

export function Default() {
  return (
    <div className="flex h-80 flex-col">
      <EmptyState
        icon={CookingPotIcon}
        title="No recipes yet."
        detail="Add one with the plus button."
      />
    </div>
  );
}

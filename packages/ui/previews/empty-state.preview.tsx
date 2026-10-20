import { EmptyState } from "@studio/ui";
import { CookingPotIcon } from "@phosphor-icons/react";

export function Default() {
  return (
    <div className="flex h-80 flex-col">
      <EmptyState
        icon={CookingPotIcon}
        title="No recipes yet."
        detail="Tap the plus button to add one."
      />
    </div>
  );
}

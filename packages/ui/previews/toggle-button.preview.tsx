import { PinIcon, StarIcon, VolumeXIcon } from "lucide-react";
import { ToggleButton } from "@studio/ui";

export function Intents() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ToggleButton aria-label="Mute" defaultPressed>
        <VolumeXIcon />
      </ToggleButton>
      <ToggleButton aria-label="Pin" defaultPressed intent="primary">
        <PinIcon />
      </ToggleButton>
      <ToggleButton aria-label="Favourite" defaultPressed intent="accent">
        <StarIcon />
      </ToggleButton>
    </div>
  );
}

export function States() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ToggleButton aria-label="Favourite" intent="accent">
        <StarIcon />
      </ToggleButton>
      <ToggleButton aria-label="Favourite" defaultPressed intent="accent">
        <StarIcon />
      </ToggleButton>
      <ToggleButton aria-label="Favourite" disabled intent="accent">
        <StarIcon />
      </ToggleButton>
    </div>
  );
}

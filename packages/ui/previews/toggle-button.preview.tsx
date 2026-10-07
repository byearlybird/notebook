import { PushPinIcon, SpeakerSlashIcon, StarIcon } from "@phosphor-icons/react";
import { ToggleButton } from "@studio/ui";

export function Intents() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ToggleButton aria-label="Mute" defaultPressed>
        <SpeakerSlashIcon />
      </ToggleButton>
      <ToggleButton aria-label="Pin" defaultPressed intent="primary">
        <PushPinIcon />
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

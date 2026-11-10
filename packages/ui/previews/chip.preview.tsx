import { BowlFoodIcon, LeafIcon } from "@phosphor-icons/react";
import { Chip } from "@studio/ui";

export function Tones() {
  return (
    <div className="flex gap-2">
      <Chip tone="success" title="Fullness">
        <BowlFoodIcon />7
      </Chip>
      <Chip tone="info" title="Fullness">
        <BowlFoodIcon />4
      </Chip>
      <Chip tone="danger" title="Fullness">
        <BowlFoodIcon />9
      </Chip>
      <Chip title="Health">
        <LeafIcon />3
      </Chip>
    </div>
  );
}

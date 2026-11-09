import { TextAlignCenterIcon, TextAlignRightIcon, TextAlignLeftIcon } from "@phosphor-icons/react";
import { ToggleGroup, ToggleGroupItem } from "@studio/ui";

export function Single() {
  return (
    <ToggleGroup aria-label="Alignment" defaultValue={["left"]}>
      <ToggleGroupItem aria-label="Left" value="left">
        <TextAlignLeftIcon />
      </ToggleGroupItem>
      <ToggleGroupItem aria-label="Center" value="center">
        <TextAlignCenterIcon />
      </ToggleGroupItem>
      <ToggleGroupItem aria-label="Right" disabled value="right">
        <TextAlignRightIcon />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

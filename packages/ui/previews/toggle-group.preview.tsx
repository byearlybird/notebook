import { TextAlignCenterIcon, TextAlignEndIcon, TextAlignStartIcon } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@studio/ui";

export function Single() {
  return (
    <ToggleGroup aria-label="Alignment" defaultValue={["left"]}>
      <ToggleGroupItem aria-label="Left" value="left">
        <TextAlignStartIcon />
      </ToggleGroupItem>
      <ToggleGroupItem aria-label="Center" value="center">
        <TextAlignCenterIcon />
      </ToggleGroupItem>
      <ToggleGroupItem aria-label="Right" disabled value="right">
        <TextAlignEndIcon />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

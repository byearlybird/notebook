import { TextBIcon, TextItalicIcon, TextStrikethroughIcon } from "@phosphor-icons/react";
import { ToggleGroup, ToggleGroupItem } from "@byearlybird/ui";
import type { ReactNode } from "react";
import { TEXT_STYLES } from "../libs/entries/rich-text";
import type { TextStyle } from "../libs/entries/rich-text";
import { ToolTooltip } from "./tool-button";

const STYLE_TOOLS: Record<TextStyle, { label: string; icon: ReactNode }> = {
  bold: { label: "Bold", icon: <TextBIcon /> },
  italic: { label: "Italic", icon: <TextItalicIcon /> },
  strikethrough: { label: "Strikethrough", icon: <TextStrikethroughIcon /> },
};

export function StyleTools({
  active,
  onToggle,
}: {
  active: readonly TextStyle[];
  onToggle: (style: TextStyle) => void;
}) {
  return (
    <ToggleGroup<TextStyle> aria-label="Text style" multiple value={active}>
      {TEXT_STYLES.map((style) => (
        <ToolTooltip key={style} tool={style} label={STYLE_TOOLS[style].label}>
          <ToggleGroupItem
            aria-label={STYLE_TOOLS[style].label}
            value={style}
            onClick={() => onToggle(style)}
          >
            {STYLE_TOOLS[style].icon}
          </ToggleGroupItem>
        </ToolTooltip>
      ))}
    </ToggleGroup>
  );
}

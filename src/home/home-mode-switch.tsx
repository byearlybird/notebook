import { RowsIcon } from "@phosphor-icons/react";
import { SegmentedControl, SegmentedControlItem, ToggleButton } from "@byearlybird/ui";

export type HomeMode = "days" | "weeks";

export function HomeModeSwitch({
  mode,
  onChange,
  className,
}: {
  mode: HomeMode;
  onChange: (mode: HomeMode) => void;
  className?: string;
}) {
  return (
    <SegmentedControl
      aria-label="Show"
      intent="secondary"
      size="sm"
      className={className}
      value={mode}
      onValueChange={(value) => onChange(value === "weeks" ? "weeks" : "days")}
    >
      <SegmentedControlItem value="days" className="flex-1">
        Days
      </SegmentedControlItem>
      <SegmentedControlItem value="weeks" className="flex-1">
        Weeks
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

export function HomeModeToggle({
  mode,
  onChange,
  className,
}: {
  mode: HomeMode;
  onChange: (mode: HomeMode) => void;
  className?: string;
}) {
  return (
    <ToggleButton
      intent="ghost"
      className={className}
      aria-label="Weeks"
      pressed={mode === "weeks"}
      onPressedChange={(pressed) => onChange(pressed ? "weeks" : "days")}
    >
      <RowsIcon />
    </ToggleButton>
  );
}

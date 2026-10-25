import { RowsIcon } from "@phosphor-icons/react";
import { SegmentedControl, SegmentedControlItem, ToggleButton } from "@studio/ui";

/** Home shows every day, or one card per week to skim. */
export type HomeMode = "days" | "weeks";

/** The sidebar's switch, with room to name both modes. */
export function HomeModeSwitch({
  mode,
  onChange,
}: {
  mode: HomeMode;
  onChange: (mode: HomeMode) => void;
}) {
  return (
    <SegmentedControl
      aria-label="Show"
      className="flex w-full"
      value={mode}
      onValueChange={(value) => onChange(value === "weeks" ? "weeks" : "days")}
    >
      <SegmentedControlItem intent="secondary" value="days" className="flex-1">
        Days
      </SegmentedControlItem>
      <SegmentedControlItem intent="secondary" value="weeks" className="flex-1">
        Weeks
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

/** The top bar's switch on a narrow screen: one button, pressed while the weeks show. */
export function HomeModeToggle({
  mode,
  onChange,
}: {
  mode: HomeMode;
  onChange: (mode: HomeMode) => void;
}) {
  return (
    <ToggleButton
      intent="ghost"
      aria-label="Weeks"
      pressed={mode === "weeks"}
      onPressedChange={(pressed) => onChange(pressed ? "weeks" : "days")}
    >
      <RowsIcon />
    </ToggleButton>
  );
}

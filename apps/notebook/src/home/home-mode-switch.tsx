import { RowsIcon } from "@phosphor-icons/react";
import { SegmentedControl, SegmentedControlItem, ToggleButton } from "@studio/ui";

/** Home shows every day, or one card per week to skim. */
export type HomeMode = "days" | "weeks";

/**
 * The switch with room to name both modes: above the sidebar's calendar, and
 * in the top bar from a tablet's width.
 */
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

/** The top bar's switch on a phone: one button, pressed while the weeks show. */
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

import { LayoutGridIcon, MenuIcon } from "lucide-react";
import { SegmentedControl, SegmentedControlItem } from "@studio/ui";

export function Labels() {
  return (
    <SegmentedControl aria-label="Filter" defaultValue="all">
      <SegmentedControlItem value="all">All</SegmentedControlItem>
      <SegmentedControlItem value="open">Open</SegmentedControlItem>
      <SegmentedControlItem value="done">Done</SegmentedControlItem>
      <SegmentedControlItem disabled value="archived">
        Archived
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

export function Icons() {
  return (
    <SegmentedControl aria-label="View" defaultValue="list">
      <SegmentedControlItem aria-label="List" value="list">
        <MenuIcon />
      </SegmentedControlItem>
      <SegmentedControlItem aria-label="Grid" value="grid">
        <LayoutGridIcon />
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

export function Secondary() {
  return (
    <SegmentedControl aria-label="Show" intent="secondary" defaultValue="days">
      <SegmentedControlItem value="days">Days</SegmentedControlItem>
      <SegmentedControlItem value="weeks">Weeks</SegmentedControlItem>
      <SegmentedControlItem value="months">Months</SegmentedControlItem>
    </SegmentedControl>
  );
}

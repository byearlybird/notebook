import { BarbellIcon, ClockCounterClockwiseIcon, GearIcon } from "@phosphor-icons/react";
import { TabBar, TabBarItem } from "@studio/ui";

export function Default() {
  return (
    <div className="max-w-sm">
      <TabBar>
        <TabBarItem active href="#workouts">
          <BarbellIcon />
          Workouts
        </TabBarItem>
        <TabBarItem href="#history">
          <ClockCounterClockwiseIcon />
          History
        </TabBarItem>
        <TabBarItem href="#settings">
          <GearIcon />
          Settings
        </TabBarItem>
      </TabBar>
    </div>
  );
}

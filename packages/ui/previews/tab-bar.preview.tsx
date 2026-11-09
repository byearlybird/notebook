import { ClockCounterClockwiseIcon, GearIcon, BarbellIcon } from "@phosphor-icons/react";
import { TabBar, TabBarItem } from "@studio/ui";
import { useState } from "react";

const tabs = [
  { id: "workouts", label: "Workouts", icon: <BarbellIcon /> },
  { id: "history", label: "History", icon: <ClockCounterClockwiseIcon /> },
  { id: "settings", label: "Settings", icon: <GearIcon /> },
];

export function Default() {
  const [activeId, setActiveId] = useState("workouts");

  return (
    <div className="max-w-sm">
      <TabBar>
        {tabs.map((tab) => (
          <TabBarItem
            key={tab.id}
            active={tab.id === activeId}
            href={`#${tab.id}`}
            onClick={(event) => {
              event.preventDefault();
              setActiveId(tab.id);
            }}
          >
            {tab.icon}
            {tab.label}
          </TabBarItem>
        ))}
      </TabBar>
    </div>
  );
}

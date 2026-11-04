import { HistoryIcon, SettingsIcon, WeightTildeIcon } from "lucide-react";
import { TabBar, TabBarItem } from "@studio/ui";
import { useState } from "react";

const tabs = [
  { id: "workouts", label: "Workouts", icon: <WeightTildeIcon /> },
  { id: "history", label: "History", icon: <HistoryIcon /> },
  { id: "settings", label: "Settings", icon: <SettingsIcon /> },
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

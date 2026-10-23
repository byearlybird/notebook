import { UpdatePrompt, WelcomeDialog } from "@studio/app";
import { absurd } from "@studio/utils";
import { Component, useState, type ReactNode } from "react";
import { DailyNotesView } from "./home/daily-notes-view.tsx";
import { NOTEBOOK_APP } from "./db.ts";
import { HabitsView } from "./habits/habits-view.tsx";
import { NavSidebar } from "./layout/nav-sidebar.tsx";
import { SettingsView } from "./settings/settings-view.tsx";
import { TabNav } from "./layout/tab-nav.tsx";
import type { Tab } from "./layout/tabs.tsx";
import { TasksView } from "./tasks/tasks-view.tsx";

/** The tab on screen; Home opens on a date, today unless another tab sent it elsewhere. */
type View =
  | { tab: "home"; date: Date }
  | { tab: "tasks" }
  | { tab: "habits" }
  | { tab: "settings" };

export function App() {
  const [view, setView] = useState<View>(() => ({ tab: "home", date: new Date() }));

  const selectTab = (tab: Tab) => {
    if (tab === view.tab) return;
    setView(tab === "home" ? { tab, date: new Date() } : { tab });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden lg:flex-row">
      <NavSidebar tab={view.tab} onSelectTab={selectTab} />
      {/* Keyed so another tab mounts fresh, with the navigation still there to reach it. */}
      <ReadErrorBoundary key={view.tab}>
        <CurrentView view={view} onOpenDate={(date) => setView({ tab: "home", date })} />
      </ReadErrorBoundary>
      <TabNav tab={view.tab} onSelectTab={selectTab} />
      <WelcomeDialog app={NOTEBOOK_APP} />
      <UpdatePrompt appName={NOTEBOOK_APP.name} />
    </div>
  );
}

function CurrentView({ view, onOpenDate }: { view: View; onOpenDate: (date: Date) => void }) {
  switch (view.tab) {
    case "home":
      return <DailyNotesView initialDate={view.date} />;
    case "tasks":
      return <TasksView onOpenDate={onOpenDate} />;
    case "habits":
      return <HabitsView />;
    case "settings":
      return <SettingsView />;
    default:
      return absurd(view);
  }
}

/**
 * Shows a message in place of the tab once rendering it throws, such as a
 * read that useLiveQuery throws; without it the page would go blank. A class
 * because React only lets a class component catch. React logs what it catches
 * (its default onCaughtError calls console.error), so this doesn't log again.
 */
class ReadErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p role="alert" className="p-6 text-sm">
        Couldn't read your notebook. Reload to try again.
      </p>
    );
  }
}

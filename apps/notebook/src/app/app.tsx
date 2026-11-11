import { ErrorBoundary, SaveFailedDialog, UpdatePrompt, useAtom, WelcomeDialog } from "@studio/app";
import { absurd, localDayFromKey, localDayKey } from "@studio/utils";
import { useState } from "react";
import { useCalendarRefresh } from "../calendar/calendar-store";
import { NOTEBOOK_APP } from "../db";
import { HabitsView } from "../habits/habits-view";
import { DailyNotesView } from "../home/daily-notes-view";
import { NavSidebar } from "./nav-sidebar";
import { TabNav } from "./tab-nav";
import { $openDay, $route, openHomeAt } from "./router";
import type { RouteName } from "./router";
import { NotebookSearch } from "../search/search-palette";
import { SettingsView } from "../settings/settings-view";
import { TasksView } from "../tasks/tasks-view";

export function App() {
  useCalendarRefresh();
  const route = useAtom($route);
  const openDay = useAtom($openDay);
  return (
    <div className="flex h-full flex-col overflow-hidden lg:flex-row lg:pt-[env(safe-area-inset-top)]">
      <NavSidebar />
      {/* Shown in place of the tab, with the navigation still there to leave it. The key
          starts it over on every navigation, opening a day on Home included. */}
      <ErrorBoundary
        key={`${route}:${openDay?.openCount ?? "today"}`}
        fallback={
          <p role="alert" className="p-6 text-sm">
            Couldn't read your notebook. Reload to try again.
          </p>
        }
      >
        {route ? <Tab route={route} /> : <p className="p-6 text-sm">This page doesn't exist.</p>}
      </ErrorBoundary>
      <TabNav />
      <NotebookSearch />
      <WelcomeDialog app={NOTEBOOK_APP} />
      <UpdatePrompt app={NOTEBOOK_APP} />
      <SaveFailedDialog />
    </div>
  );
}

function Tab({ route }: { route: RouteName }) {
  switch (route) {
    case "home":
      return <Home />;
    case "tasks":
      return <TasksView onOpenDate={(date) => openHomeAt(localDayKey(date))} />;
    case "habits":
      return <HabitsView />;
    case "settings":
      return <SettingsView />;
    default:
      return absurd(route);
  }
}

/** Opens at the day `$openDay` holds, or today. The error boundary's key remounts it for each opening. */
function Home() {
  const openDay = useAtom($openDay);
  const [initialDate] = useState(() => (openDay ? localDayFromKey(openDay.dayKey) : new Date()));
  return <DailyNotesView initialDate={initialDate} />;
}

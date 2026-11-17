import { useStore } from "@nanostores/react";
import { ErrorBoundary, SaveFailedDialog, WelcomeDialog } from "@studio/app";
import { Button } from "@studio/ui";
import { absurd, localDayFromKey, parseDayKey } from "@studio/utils";
import { useCalendarSync } from "../calendar/calendar-store";
import { NOTEBOOK_APP } from "../db";
import { HabitsView } from "../habits/habits-view";
import { useMergeDuplicateHabits } from "../habits/use-habits";
import { DailyNotesView } from "../home/daily-notes-view";
import { NavSidebar } from "./nav-sidebar";
import { TabNav } from "./tab-nav";
import { $dayOpenCount, $router } from "./router";
import { NotebookSearch } from "../search/search-palette";
import { SettingsSheet } from "../settings/settings-sheet";
import { TasksView } from "../tasks/tasks-view";
import { useKeyboardAvoidance } from "../editor/keyboard-inset";

export function App() {
  useCalendarSync();
  useKeyboardAvoidance();
  useMergeDuplicateHabits();
  const page = useStore($router);
  const dayOpenCount = useStore($dayOpenCount);
  return (
    // Ends at the software keyboard's top (`useKeyboardAvoidance`)
    <div className="flex h-[calc(100%-var(--keyboard-inset,0px))] overflow-hidden lg:pt-[env(safe-area-inset-top)]">
      <NavSidebar />
      {/* Starts as far down as the nav's first item, below the strip that holds the
          Mac app's traffic lights, so the columns' first rows line up. That band
          drags the window too. */}
      <div
        data-tauri-drag-region
        className="flex min-h-0 min-w-0 flex-1 flex-col md:pt-5 lg:flex-row"
      >
        {/* Shown in place of the tab, with the navigation still there to leave it. The key
            starts it over on every navigation, opening a day on Home included. */}
        <ErrorBoundary
          key={`${page?.path}:${dayOpenCount}`}
          fallback={
            <div role="alert" className="flex flex-col items-start gap-3 p-6 text-sm">
              <p>Couldn't read your notebook.</p>
              {/* Loading the page again reads the notebook afresh */}
              <Button size="sm" intent="secondary" onClick={() => window.location.reload()}>
                Try again
              </Button>
            </div>
          }
        >
          <Tab page={page} />
        </ErrorBoundary>
      </div>
      <TabNav />
      <NotebookSearch />
      <SettingsSheet />
      <WelcomeDialog app={NOTEBOOK_APP} />
      <SaveFailedDialog />
    </div>
  );
}

function Tab({ page }: { page: ReturnType<typeof $router.get> }) {
  if (page === undefined) return <DailyNotesView />;
  switch (page.route) {
    case "home":
      return <DailyNotesView />;
    case "day": {
      // A path with something other than a day in it opens at today, as Home does
      const day = parseDayKey(page.params.dayKey, "day");
      return <DailyNotesView initialDate={day.ok ? localDayFromKey(day.value) : undefined} />;
    }
    case "tasks":
      return <TasksView />;
    case "habits":
      return <HabitsView />;
    default:
      return absurd(page);
  }
}

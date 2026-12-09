import { useStore } from "@nanostores/react";
import { dataFile } from "@studio/app/account-data";
import {
  AccountProvider,
  ErrorBoundary,
  SaveFailedDialog,
  UpdatePrompt,
  WelcomeDialog,
} from "@studio/app";
import { Button } from "@studio/ui";
import { absurd, localDayFromKey, parseDayKey } from "@studio/utils";
import { useSyncExternalStore } from "react";
import { account, data } from "../client";
import { NotebookTargetContext } from "../entries/use-notebook";
import { NOTEBOOK_APP } from "../notebook-app";
import { HabitsView } from "../habits/habits-view";
import { useMergeDuplicateHabits } from "../habits/use-habits";
import { DailyNotesView } from "../home/daily-notes-view";
import { NavSidebar } from "./nav-sidebar";
import { TabNav } from "./tab-nav";
import { $dayOpenCount, $router } from "./router";
import { NotebookSearch } from "../search/search-palette";
import { SettingsSheet } from "../settings/settings-sheet";
import { useCalendarSync } from "../calendar/calendar-store";
import { TasksView } from "../tasks/tasks-view";
import { useKeyboardAvoidance } from "../editor/keyboard-inset";

export function App() {
  // Undefined at first on a device that syncs, until the session says whether it still does:
  // a moment, as it reads the key the device holds without waiting on the server.
  const target = useSyncExternalStore(data.subscribe, () => data.target);
  return (
    <AccountProvider account={account}>
      {target && (
        <NotebookTargetContext value={target}>
          {/* The navigation, search and habits read the notebook too, outside the tab's own
              boundary. A file that can't open fails them all, and without this nothing
              would catch it and React would leave an empty page. */}
          <ErrorBoundary key={dataFile("notebook", target)} fallback={<ReadFailed />}>
            <Notebook file={dataFile("notebook", target)} />
          </ErrorBoundary>
        </NotebookTargetContext>
      )}
    </AccountProvider>
  );
}

function ReadFailed() {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-6 text-sm">
      <p>Couldn't read your notebook.</p>
      <p className="text-muted">This browser may be blocking storage for this site.</p>
      {/* Loading the page again reads the notebook afresh */}
      <Button size="sm" intent="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </div>
  );
}

function Notebook({ file }: { file: string }) {
  useKeyboardAvoidance();
  useMergeDuplicateHabits();
  useCalendarSync();
  const page = useStore($router);
  const dayOpenCount = useStore($dayOpenCount);
  return (
    // Ends at the software keyboard's top (`useKeyboardAvoidance`)
    <div className="flex h-[calc(100%-var(--keyboard-inset,0px))] overflow-hidden lg:pt-[env(safe-area-inset-top)]">
      <NavSidebar />
      {/* Starts as far down as the nav's first item, below the sidebar's top
          strip, so the columns' first rows line up. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:pt-5 lg:flex-row">
        {/* Shown in place of the tab, with the navigation still there to leave it. The key
            starts it over on every navigation, opening a day on Home included, and when
            signing in changes the file: the editor's debounced save holds the database it
            mounted with (`useDebouncedSave`). */}
        <ErrorBoundary key={`${file}:${page?.path}:${dayOpenCount}`} fallback={<ReadFailed />}>
          <Tab page={page} />
        </ErrorBoundary>
      </div>
      <TabNav />
      <NotebookSearch />
      <SettingsSheet />
      <WelcomeDialog app={NOTEBOOK_APP} />
      <UpdatePrompt app={NOTEBOOK_APP} />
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

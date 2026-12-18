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
  const target = useSyncExternalStore(data.subscribe, () => data.target);
  return (
    <AccountProvider account={account}>
      {target && (
        <NotebookTargetContext value={target}>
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
      <Button size="sm" intent="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </div>
  );
}

function Notebook({ file }: { file: string }) {
  useKeyboardAvoidance();
  useCalendarSync();
  const page = useStore($router);
  const dayOpenCount = useStore($dayOpenCount);
  return (
    <div className="flex h-[calc(100%-var(--keyboard-inset,0px))] overflow-hidden lg:pt-[env(safe-area-inset-top)]">
      <NavSidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:pt-5 lg:flex-row">
        {/* The key changes with the file too: the editor's debounced save holds the database it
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

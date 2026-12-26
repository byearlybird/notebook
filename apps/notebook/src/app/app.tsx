import { newDatabaseID } from "@studio/contract/ids";
import { useStore } from "@nanostores/react";
import { dataFile } from "@byearlybird/starling-client";
import type { DataTarget } from "@byearlybird/starling-client";
import {
  AccountProvider,
  ErrorBoundary,
  SaveFailedDialog,
  UpdatePrompt,
  WelcomeDialog,
} from "@studio/app";
import { Button } from "@byearlybird/ui";
import { absurd, DayKeySchema, localDayFromKey } from "@studio/utils";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { account, useDatabase, useQuery } from "../client";
import { NotebookContext } from "../use-notebook";
import { homeOf } from "../notebooks/all-notebooks";
import { ManageNotebooksSheet, NewNotebookDialog } from "../notebooks/manage-notebooks";
import { shownNotebook } from "../notebooks/notebook-list";
import type { NotebookListing } from "../notebooks/notebook-list";
import { $openNotebook } from "../notebooks/open-notebook";
import {
  NotebooksContext,
  useDeletedNotebookCleanup,
  useHomeSync,
} from "../notebooks/use-notebooks";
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
import { useKeyboardAvoidance } from "../shared/keyboard-inset";

export function App() {
  const target = useSyncExternalStore(account.session.subscribe, () => account.session.target);
  return (
    <AccountProvider account={account}>
      {target && (
        <ErrorBoundary key={dataFile("notebook", target)} fallback={<ReadFailed />}>
          <Notebooks target={target} />
        </ErrorBoundary>
      )}
    </AccountProvider>
  );
}

function Notebooks({ target }: { target: DataTarget }) {
  const { data: listed, error } = useQuery(homeOf(target), "notebooks");
  const home = useDatabase(homeOf(target));
  const wanted = useStore($openNotebook);
  const shown = listed && shownNotebook(listed, wanted);
  const [replaceFailed, setReplaceFailed] = useState<unknown>();
  useDeletedNotebookCleanup(target, shown?.id);
  useHomeSync(target);
  const isEmpty = listed?.length === 0;
  useEffect(() => {
    if (isEmpty) home.mutate.replaceEmptyList(newDatabaseID()).catch(setReplaceFailed);
  }, [isEmpty, home]);
  // Rethrown for the error boundary as they came, whether or not they are Errors
  /* eslint-disable typescript/only-throw-error */
  if (error) throw error;
  if (replaceFailed) throw replaceFailed;
  /* eslint-enable typescript/only-throw-error */
  if (!listed || !shown) return null;
  return <ShownNotebook target={target} listed={listed} open={shown} />;
}

function ShownNotebook({
  target,
  listed,
  open,
}: {
  target: DataTarget;
  listed: readonly NotebookListing[];
  open: NotebookListing;
}) {
  const ref = useMemo(() => ({ target, notebookID: open.id }), [target, open.id]);
  const notebooks = useMemo(() => ({ target, listed, open }), [target, listed, open]);
  const file = `${dataFile("notebook", target)}:${open.id}`;
  return (
    <NotebooksContext value={notebooks}>
      <NotebookContext value={ref}>
        <ErrorBoundary key={file} fallback={<ReadFailed />}>
          <Notebook file={file} />
        </ErrorBoundary>
      </NotebookContext>
    </NotebooksContext>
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
      <NewNotebookDialog />
      <ManageNotebooksSheet />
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
      const day = DayKeySchema.safeParse(page.params.dayKey);
      return <DailyNotesView initialDate={day.success ? localDayFromKey(day.data) : undefined} />;
    }
    case "tasks":
      return <TasksView />;
    case "habits":
      return <HabitsView />;
    default:
      return absurd(page);
  }
}

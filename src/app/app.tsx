import { useStore } from "@nanostores/react";
import type { DataTarget } from "@byearlybird/starling-client";
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ErrorBoundary } from "./error-boundary";
import { ReadFailed } from "./read-failed";
import { SaveFailedDialog } from "../shared/save-failed-dialog";
import { UpdatePrompt } from "./update-prompt";
import { WelcomeDialog } from "../account/account-panel";
import { account, useDatabase, useQuery } from "../client";
import { homeOf, ownerOf } from "../notebooks/all-notebooks";
import { ManageNotebooksSheet, NewNotebookDialog } from "../notebooks/manage-notebooks";
import { newNotebookID, shownNotebook } from "../notebooks/notebook-list";
import type { NotebookID, NotebookListing } from "../notebooks/notebook-list";
import { $openNotebook } from "../notebooks/open-notebook";
import { NotebooksContext, useDeletedNotebookCleanup } from "../notebooks/use-notebooks";
import { NavSidebar } from "./nav-sidebar";
import { TabNav } from "./tab-nav";
import { $dayOpenCount, router } from "./router";
import { NotebookSearch } from "../search/search-palette";
import { SettingsSheet } from "../settings/settings-sheet";
import { useCalendarSync } from "../calendar/calendar-store";
import { useKeyboardAvoidance } from "../shared/keyboard-inset";

export function App() {
  const target = useSyncExternalStore(account.subscribe, () => account.session.target);
  return (
    <ErrorBoundary key={ownerOf(target)} fallback={<ReadFailed />}>
      <Notebooks target={target} />
    </ErrorBoundary>
  );
}

function Notebooks({ target }: { target: DataTarget }) {
  const { data: listed, error } = useQuery(homeOf(target), "notebooks");
  const home = useDatabase(homeOf(target));
  const wanted = useStore($openNotebook);
  const shown = listed && shownNotebook(listed, wanted);
  const [replaceFailed, setReplaceFailed] = useState<unknown>();
  useDeletedNotebookCleanup(target, shown?.id);
  const isEmpty = listed?.length === 0;
  useEffect(() => {
    if (isEmpty) home.mutate.replaceEmptyList(newNotebookID()).catch(setReplaceFailed);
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
  const notebooks = useMemo(() => ({ target, listed, open }), [target, listed, open]);
  return (
    <NotebooksContext value={notebooks}>
      <ErrorBoundary key={open.id} fallback={<ReadFailed />}>
        <Notebook notebookID={open.id} />
      </ErrorBoundary>
    </NotebooksContext>
  );
}

function Notebook({ notebookID }: { notebookID: NotebookID }) {
  useKeyboardAvoidance();
  useCalendarSync();
  const dayOpenCount = useStore($dayOpenCount);
  return (
    <div className="flex h-[calc(100%-var(--keyboard-inset,0px))] overflow-hidden lg:pt-[env(safe-area-inset-top)]">
      <NavSidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:pt-5 lg:flex-row">
        {/* The key changes with the notebook too: the editor's debounced save holds the database it
            mounted with (`useDebouncedSave`). */}
        <Fragment key={`${notebookID}:${dayOpenCount}`}>
          <router.Routes />
        </Fragment>
      </div>
      <TabNav />
      <NotebookSearch />
      <SettingsSheet />
      <NewNotebookDialog />
      <ManageNotebooksSheet />
      <WelcomeDialog />
      <UpdatePrompt />
      <SaveFailedDialog />
    </div>
  );
}

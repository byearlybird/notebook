import { ErrorBoundary } from "@byearlybird/router/react";
import { useStore } from "@nanostores/react";
import { Fragment, useMemo } from "react";
import { ReadFailed } from "./read-failed";
import { SaveFailedDialog } from "../shared/save-failed-dialog";
import { UpdatePrompt } from "./update-prompt";
import { WelcomeDialog } from "../account/account-panel";
import { useSession } from "../client";
import { ManageNotebooksSheet, NewNotebookDialog } from "../notebooks/manage-notebooks";
import { shownNotebook } from "../libs/notebooks/notebook-list";
import type { NotebookID } from "../libs/notebooks/notebook-list";
import { $openNotebook } from "../notebooks/open-notebook";
import {
  NotebooksContext,
  useDeletedNotebookCleanup,
  useListedNotebooks,
} from "../notebooks/use-notebooks";
import type { Notebooks as NotebooksValue } from "../notebooks/use-notebooks";
import { NavSidebar } from "./nav-sidebar";
import { TabNav } from "./tab-nav";
import { $dayOpenCount, router } from "./router";
import { NotebookSearch } from "../search/search-palette";
import { SettingsSheet } from "../settings/settings-sheet";
import { useCalendarSync } from "../calendar/calendar-store";
import { useKeyboardAvoidance } from "../shared/keyboard-inset";

export function App() {
  const session = useSession();
  return (
    // A boundary stays failed until its `key` changes.
    <ErrorBoundary
      key={session.kind === "signed-out" ? "signed-out" : session.user.id}
      fallback={ReadFailed}
    >
      <Notebooks />
    </ErrorBoundary>
  );
}

function Notebooks() {
  const listed = useListedNotebooks();
  const wanted = useStore($openNotebook);
  const open = listed && shownNotebook(listed, wanted);
  useDeletedNotebookCleanup(open?.id);
  if (!listed || !open) return null;
  return <ShownNotebook listed={listed} open={open} />;
}

function ShownNotebook({ listed, open }: NotebooksValue) {
  const notebooks = useMemo(() => ({ listed, open }), [listed, open]);
  return (
    <NotebooksContext value={notebooks}>
      <ErrorBoundary key={open.id} fallback={ReadFailed}>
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

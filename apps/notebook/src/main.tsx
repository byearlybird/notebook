import { mountApp } from "@studio/app/mount";
import { createRouter } from "@tanstack/react-router";
import "./index.css";
import { NOTEBOOK_APP, openNotebook } from "./db";
import { moodsToNotes } from "@studio/notebook-core/entries/moods-to-notes";
import { pinWeekEntries } from "@studio/notebook-core/entries/pin-week-entries";
import { routeTree } from "./routeTree.gen";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: () => <p className="p-6 text-sm">This page doesn't exist.</p>,
  // Shown in place of the tab, with the navigation still there to leave it. Mostly a read
  // that useLiveQuery throws; React logs every error a boundary catches, so this only shows it.
  defaultErrorComponent: () => (
    <p role="alert" className="p-6 text-sm">
      Couldn't read your notebook. Reload to try again.
    </p>
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

mountApp({
  app: NOTEBOOK_APP,
  async open() {
    const client = await openNotebook();
    // Before the first render, so no view shows a week entry on its week's
    // Sunday. If it fails they show there unpinned, and the next open retries.
    await pinWeekEntries(client.space).catch((error: unknown) => {
      console.error("Could not pin the notebook's week entries", error);
    });
    // Before the first render too, since the views no longer know a mood. If it
    // fails, the next open retries.
    await moodsToNotes(client.space).catch((error: unknown) => {
      console.error("Could not turn the notebook's moods into notes", error);
    });
    return client;
  },
  router,
});

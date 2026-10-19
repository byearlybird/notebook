import { UpdatePrompt, WelcomeDialog } from "@studio/app";
import { Component, type ReactNode } from "react";
import { DailyNotesView } from "./daily-notes-view.tsx";
import { NOTEBOOK_APP } from "./db.ts";

export function App() {
  return (
    <div className="flex h-full flex-col overflow-hidden lg:flex-row">
      <ReadErrorBoundary>
        <DailyNotesView />
      </ReadErrorBoundary>
      <WelcomeDialog app={NOTEBOOK_APP} />
      <UpdatePrompt appName={NOTEBOOK_APP.name} />
    </div>
  );
}

/**
 * Shows a message in place of the notes once rendering them throws, such as a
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

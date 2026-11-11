import {
  ErrorBoundary,
  NotFound,
  ReadFailed,
  SaveFailedDialog,
  UpdatePrompt,
  WelcomeDialog,
} from "@studio/app";
import { PLATES_APP } from "../db";
import { HomePage } from "./home-page";

export function App() {
  // One screen, and nothing changes the URL while the page is up, so one read
  // tells it from a URL that names nothing.
  const isHome = window.location.pathname === "/";
  return (
    <>
      <div className="h-full">
        <ErrorBoundary fallback={<ReadFailed app={PLATES_APP} />}>
          {isHome ? <HomePage /> : <NotFound />}
        </ErrorBoundary>
      </div>
      <WelcomeDialog app={PLATES_APP} />
      <UpdatePrompt app={PLATES_APP} />
      <SaveFailedDialog />
    </>
  );
}

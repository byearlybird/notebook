import { ErrorBoundary, ReadFailed, SaveFailedDialog, WelcomeDialog } from "@studio/app";
import { PLATES_APP } from "../db";
import { HomePage } from "./home-page";

export function App() {
  return (
    <>
      <div className="h-full">
        <ErrorBoundary fallback={<ReadFailed app={PLATES_APP} />}>
          <HomePage />
        </ErrorBoundary>
      </div>
      <WelcomeDialog app={PLATES_APP} />
      <SaveFailedDialog />
    </>
  );
}

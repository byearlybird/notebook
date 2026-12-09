import {
  AccountProvider,
  ErrorBoundary,
  ReadFailed,
  SaveFailedDialog,
  UpdatePrompt,
  WelcomeDialog,
} from "@studio/app";
import { useSyncExternalStore } from "react";
import { account, data } from "../client";
import { PLATES_APP } from "../plates-app";
import { PlatesTargetContext } from "../plates";
import { HomePage } from "./home-page";

export function App() {
  // Undefined at first on a device that syncs, until the session says whether it still does:
  // a moment, as it reads the key the device holds without waiting on the server.
  const target = useSyncExternalStore(data.subscribe, () => data.target);
  return (
    <AccountProvider account={account}>
      <div className="h-full">
        {target && (
          <PlatesTargetContext value={target}>
            <ErrorBoundary fallback={<ReadFailed app={PLATES_APP} />}>
              <HomePage />
            </ErrorBoundary>
          </PlatesTargetContext>
        )}
      </div>
      <WelcomeDialog app={PLATES_APP} />
      <UpdatePrompt app={PLATES_APP} />
      <SaveFailedDialog />
    </AccountProvider>
  );
}

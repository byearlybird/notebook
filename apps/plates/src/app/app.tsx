import {
  AccountProvider,
  ErrorBoundary,
  ReadFailed,
  SaveFailedDialog,
  UpdatePrompt,
  WelcomeDialog,
} from "@studio/app";
import { useSyncExternalStore } from "react";
import { account } from "../client";
import { PLATES_APP } from "../plates-app";
import { PlatesTargetContext } from "../plates";
import { HomePage } from "./home-page";

export function App() {
  const target = useSyncExternalStore(account.session.subscribe, () => account.session.target);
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

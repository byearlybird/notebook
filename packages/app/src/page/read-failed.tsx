import type { AppIdentity } from "../app-identity";
import { Page } from "./page";
import { BackButton, PageHeader } from "./page-header";

/**
 * The screen for an `ErrorBoundary`'s fallback: mostly a failed read from this device's storage,
 * thrown by `useLiveQuery`. React logs every error a boundary catches, so this
 * only shows it.
 */
export function ReadFailed({ app }: { app: AppIdentity }) {
  return (
    <Page>
      <PageHeader title="Something went wrong" leading={<BackButton href="/" />} />
      <p role="alert" className="text-danger">
        Couldn't read your {app.data}. Reload to try again.
      </p>
    </Page>
  );
}

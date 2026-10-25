import type { AppIdentity } from "../app-identity";
import { Page } from "./page";
import { BackButton, PageHeader } from "./page-header";

/**
 * The router's error screen: mostly a failed read from this device's storage,
 * thrown by `useLiveQuery`. React logs every error a boundary catches, so this
 * only shows it.
 */
export function ReadFailed({ app }: { app: AppIdentity }) {
  return (
    <Page>
      <PageHeader title="Something went wrong" leading={<BackButton fallbackHref="/" />} />
      <p role="alert" className="text-danger">
        Couldn't read your {app.data}. Reload to try again.
      </p>
    </Page>
  );
}

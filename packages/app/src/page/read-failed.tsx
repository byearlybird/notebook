import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import type { AppIdentity } from "../app-identity";
import { Page } from "./page";

const TITLE = "Something went wrong";

/**
 * The screen for an `ErrorBoundary`'s fallback: mostly a failed read from this device's storage,
 * thrown by `useLiveQuery`. React logs every error a boundary catches, so this
 * only shows it.
 *
 * Its top is like iOS's large title: the bar with the retry button stays put, while the title
 * scrolls away under it and fades into the bar as it goes.
 */
export function ReadFailed({ app }: { app: AppIdentity }) {
  return (
    <Page>
      <div className="sticky top-0 z-10 -mx-4 flex items-center gap-2 vellum-flush px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-2 edge-on-scroll lg:-mx-6 lg:min-h-10 lg:px-6 lg:pt-6">
        <RetryButton />
        {/* The h1 below names the page for assistive tech; this is its echo */}
        <p aria-hidden className="min-w-0 flex-1 truncate text-subhead appear-on-scroll">
          {TITLE}
        </p>
      </div>
      {/* The bar can't sit inside this header, which would carry it off as
          the header scrolls away; -mt-3 pulls the title back up from the
          page's gap to sit as close under the bar as it did inside one. */}
      <header className="-mt-3 flex flex-col gap-3">
        <h1 className="page-title">{TITLE}</h1>
      </header>
      <p role="alert" className="text-danger">
        Couldn't read your {app.data}.
      </p>
    </Page>
  );
}

/** Starts the failed screen over by loading the page again. */
function RetryButton() {
  return (
    <Button
      intent="ghost"
      size="icon"
      aria-label="Try again"
      // -ml-2 lines the borderless icon up with the title below it
      className="-ml-2"
      onClick={() => window.location.reload()}
    >
      <ArrowClockwiseIcon />
    </Button>
  );
}

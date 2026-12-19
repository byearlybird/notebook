import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Button } from "@byearlybird/ui";
import type { AppIdentity } from "../app-identity";
import { Page } from "./page";

const TITLE = "Something went wrong";

export function ReadFailed({ app }: { app: AppIdentity }) {
  return (
    <Page>
      <div className="sticky top-0 z-10 -mx-4 flex items-center gap-2 vellum-flush px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-2 edge-on-scroll lg:-mx-6 lg:min-h-10 lg:px-6 lg:pt-6">
        <RetryButton />
        <p aria-hidden className="min-w-0 flex-1 truncate text-subhead appear-on-scroll">
          {TITLE}
        </p>
      </div>
      {/* The bar can't sit inside this header, which would carry it off as the header scrolls
          away; -mt-3 takes back the page's gap. */}
      <header className="-mt-3 flex flex-col gap-3">
        <h1 className="page-title">{TITLE}</h1>
      </header>
      <p role="alert" className="text-danger">
        Couldn't read your {app.data}.
      </p>
    </Page>
  );
}

function RetryButton() {
  return (
    <Button
      intent="ghost"
      size="icon"
      aria-label="Try again"
      className="-ml-2"
      onClick={() => window.location.reload()}
    >
      <ArrowClockwiseIcon />
    </Button>
  );
}

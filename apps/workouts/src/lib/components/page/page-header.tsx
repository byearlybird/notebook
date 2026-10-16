import { useGoBack } from "$lib/state/use-go-back";
import { Button } from "@studio/ui";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

type Props = {
  title?: string;
  /**
   * Pushed screens: a back button top-left, with the title on its own row below.
   * It pops history like the edge swipe; this is where it goes on a cold launch.
   */
  backHref?: string;
  /** Replaces the back arrow with text, e.g. "Done" on a screen that closes a flow */
  backLabel?: string;
  /** Buttons shown beside the title (or beside the back button) */
  actions?: ReactNode;
  /** Shown below the title, e.g. search and filters */
  children?: ReactNode;
};

export function PageHeader({ title, backHref, backLabel, actions, children }: Props) {
  const goBack = useGoBack(backHref ?? "/");

  const heading = title && (
    <h1 className="min-w-0 flex-1 font-display text-title capitalize">{title}</h1>
  );
  const actionGroup = actions && (
    <div className="ml-auto flex items-center gap-1 lg:gap-2">{actions}</div>
  );

  return (
    <header className="sticky top-0 z-10 -mx-4 flex flex-col gap-3 bg-bg/90 px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-3 backdrop-blur-md lg:-mx-6 lg:px-6 lg:pt-6">
      {backHref ? (
        <>
          <div className="-ml-2 flex items-center gap-2">
            {backLabel ? (
              // ml-2 undoes the row's offset, which only lines up a borderless icon
              <Button intent="secondary" size="sm" className="ml-2" onClick={goBack}>
                {backLabel}
              </Button>
            ) : (
              <Button intent="ghost" size="icon" aria-label="Back" onClick={goBack}>
                <ArrowLeftIcon />
              </Button>
            )}
            {actionGroup}
          </div>
          {heading}
        </>
      ) : (
        (title || actions) && (
          // As tall as an icon button with or without one, so headers of columns side by side line up
          <div className="flex items-center gap-2 lg:min-h-10">
            {heading}
            {actionGroup}
          </div>
        )
      )}
      {children}
    </header>
  );
}

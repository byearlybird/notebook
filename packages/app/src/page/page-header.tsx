import { ArrowLeftIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import type { ReactNode } from "react";
import { useGoBack } from "./use-go-back";

type PageHeaderProps = {
  /** Absent while the item it names is going away, such as during a delete */
  title?: string;
  /** Top-left, in the bar above the title: a back button, or "Done" on a screen that closes a flow */
  leading: ReactNode;
  /** Buttons at the right of the bar */
  actions?: ReactNode;
  /** Below the title, such as the date of a workout */
  children?: ReactNode;
};

/**
 * The top of a screen pushed from another, like iOS's large title: the bar
 * with `leading` and `actions` stays put, while the title and `children`
 * scroll away under it, and the title fades into the bar as they go.
 */
export function PageHeader({ title, leading, actions, children }: PageHeaderProps) {
  return (
    <>
      {/* As tall as an icon button with or without one, so headers of columns side by side line up */}
      <div className="sticky top-0 z-10 -mx-4 flex items-center gap-2 vellum-flush px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-2 edge-on-scroll lg:-mx-6 lg:min-h-10 lg:px-6 lg:pt-6">
        {leading}
        {/* The h1 below names the page for assistive tech; this is its echo */}
        {title && (
          <p
            aria-hidden
            className="min-w-0 flex-1 truncate font-display text-subhead appear-on-scroll"
          >
            {title}
          </p>
        )}
        {actions && <div className="ml-auto flex items-center gap-1 lg:gap-2">{actions}</div>}
      </div>
      {/* The bar can't sit inside this header, which would carry it off as
          the header scrolls away; -mt-3 pulls the title back up from the
          page's gap to sit as close under the bar as it did inside one. */}
      <header className="-mt-3 flex flex-col gap-3">
        {title && <h1 className="font-display text-title">{title}</h1>}
        {children}
      </header>
    </>
  );
}

/**
 * Pops back to the screen this one was pushed from, like iOS's edge swipe;
 * `fallbackHref` is where it goes on a cold launch.
 */
export function BackButton({ fallbackHref }: { fallbackHref: string }) {
  const goBack = useGoBack(fallbackHref);
  return (
    // -ml-2 lines the borderless icon up with the title below it
    <Button intent="ghost" size="icon" aria-label="Back" className="-ml-2" onClick={goBack}>
      <ArrowLeftIcon />
    </Button>
  );
}

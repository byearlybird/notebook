import { ArrowLeftIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import type { ReactNode } from "react";
import { useGoBack } from "./use-go-back.ts";

type PageHeaderProps = {
  title: string;
  /** Top-left, on its own row above the title: a back button, or "Done" on a screen that closes a flow */
  leading?: ReactNode;
  /** Buttons beside the title, or beside `leading` when there is one */
  actions?: ReactNode;
  /** Below the title, such as a search field */
  children?: ReactNode;
};

export function PageHeader({ title, leading, actions, children }: PageHeaderProps) {
  const heading = <h1 className="min-w-0 flex-1 font-display text-title">{title}</h1>;
  const actionGroup = actions && (
    <div className="ml-auto flex items-center gap-1 lg:gap-2">{actions}</div>
  );

  return (
    <header className="sticky top-0 z-10 -mx-4 flex flex-col gap-3 bg-bg/90 px-4 pt-[calc(var(--safe-top)+0.75rem)] pb-3 backdrop-blur-md lg:-mx-6 lg:px-6 lg:pt-6">
      {/* As tall as an icon button with or without one, so headers of columns side by side line up */}
      <div className="flex min-h-10 items-center gap-2">
        {leading ?? heading}
        {actionGroup}
      </div>
      {leading && heading}
      {children}
    </header>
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

/** Closes a screen that is a flow of its own, such as editing or cooking. */
export function DoneButton({ onClick }: { onClick: () => void }) {
  return (
    <Button intent="secondary" size="sm" onClick={onClick}>
      Done
    </Button>
  );
}

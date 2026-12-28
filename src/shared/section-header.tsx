import type { ReactNode } from "react";

export function SectionHeader({
  title,
  detail,
  action,
}: {
  title: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    // Centered, so an action taller than the text sits level with it.
    <header className="sticky top-0 z-10 -mx-2 mb-1 flex items-center gap-2 vellum-flush px-2 py-2">
      <div className="flex items-baseline gap-2">
        <h2 className="text-subhead font-semibold">{title}</h2>
        {detail ? <p className="text-caption font-medium text-text-muted">{detail}</p> : null}
      </div>
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      {action}
    </header>
  );
}

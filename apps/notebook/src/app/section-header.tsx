import type { ReactNode } from "react";

/**
 * The heading of a section in a tab's scrolling column, such as a day or a
 * list of tasks: its title, a muted detail, and a rule out to the edge or to
 * an action. It sticks to the top of the column while its section scrolls.
 */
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
    <header className="sticky top-0 z-10 -mx-2 mb-1 flex items-baseline gap-2 vellum-flush px-2 py-2">
      <h2 className="text-subhead font-semibold">{title}</h2>
      {detail ? <p className="text-caption font-medium text-text-muted">{detail}</p> : null}
      <span className="h-px flex-1 self-center bg-border" aria-hidden="true" />
      {action ? <span className="shrink-0 self-center">{action}</span> : null}
    </header>
  );
}

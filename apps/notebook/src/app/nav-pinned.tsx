import { Collapsible, CollapsiblePanel, CollapsibleTrigger, SidebarNavItem } from "@studio/ui";
import { formatCalendarDate, localDayFromKey } from "@studio/utils";
import { useState } from "react";
import { TaskStatusIcon } from "../editor/entry-glyph";
import type { Entry } from "../entries/entry-schema";
import { usePinnedEntries } from "../entries/use-pinned-entries";
import { openHomeAt } from "./router";

// Per device, like the window itself: collapsing the list is about this screen's room, not the account.
const COLLAPSED_KEY = "notebook.nav-pinned-collapsed";

/**
 * The nav sidebar's pinned entries, under a heading that collapses them, each a button that
 * opens its day on Home, where it is edited; nothing while none are pinned. A phone's search
 * lists them instead.
 */
export function NavPinned() {
  const pinned = usePinnedEntries();
  const [open, setOpen] = useState(() => localStorage.getItem(COLLAPSED_KEY) !== "true");
  if (!pinned || pinned.length === 0) return null;

  const toggle = (next: boolean) => {
    setOpen(next);
    if (next) localStorage.removeItem(COLLAPSED_KEY);
    else localStorage.setItem(COLLAPSED_KEY, "true");
  };

  return (
    <Collapsible open={open} onOpenChange={toggle} render={<section />}>
      <h2 className="pb-1">
        <CollapsibleTrigger className="px-3">Pinned</CollapsibleTrigger>
      </h2>
      <CollapsiblePanel>
        <div className="flex flex-col gap-1">
          {pinned.map((entry) => (
            <SidebarNavItem
              key={entry.id}
              render={<button type="button" />}
              className="font-normal"
              onClick={() => openHomeAt(entry.date)}
            >
              <EntryMark entry={entry} />
              <span className="truncate">
                {entry.text || formatCalendarDate(localDayFromKey(entry.date))}
              </span>
            </SidebarNavItem>
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** The entry's own mark, a bullet or its task's status, in the column the tabs' icons take. */
function EntryMark({ entry }: { entry: Entry }) {
  return (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center">
      {entry.kind === "task" ? (
        <TaskStatusIcon status={entry.status} className="size-4.5" />
      ) : (
        <span className="size-1.5 rounded-full bg-current" />
      )}
    </span>
  );
}

import { Collapsible, CollapsiblePanel, CollapsibleTrigger, SidebarNavItem } from "@byearlybird/ui";
import { formatCalendarDate, localDayFromKey } from "@studio/utils";
import { useState } from "react";
import { TaskStatusIcon } from "../editor/entry-glyph";
import type { Entry } from "../libs/entries/entry-schema";
import { usePinnedEntries } from "../entries/use-pinned-entries";
import { openHomeAt } from "./router";

const COLLAPSED_KEY = "notebook.nav-pinned-collapsed";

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

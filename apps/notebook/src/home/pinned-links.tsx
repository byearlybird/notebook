import { SidebarNavItem } from "@studio/ui";
import { formatCalendarDate, localDayFromKey } from "@studio/utils";
import { TaskStatusIcon } from "../editor/entry-glyph";
import type { Entry } from "../entries/entry-schema";

/**
 * The pinned entries, each a button that opens its day on Home, where it is
 * edited, in the nav sidebar from a tablet's width. A phone's search lists them instead.
 */
export function PinnedLinks({
  entries,
  onOpen,
}: {
  entries: Entry[];
  onOpen: (entry: Entry) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      {entries.map((entry) => (
        <SidebarNavItem
          key={entry.id}
          render={<button type="button" />}
          className="font-normal"
          onClick={() => onOpen(entry)}
        >
          <EntryMark entry={entry} />
          <span className="truncate">
            {entry.text || formatCalendarDate(localDayFromKey(entry.date))}
          </span>
        </SidebarNavItem>
      ))}
    </div>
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

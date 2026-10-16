import { CircleIcon, DotIcon, DotsSixVerticalIcon } from "@phosphor-icons/react";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@studio/ui";
import { useRef, useState } from "react";
import type { EntryKind } from "./entries/entry-schema.ts";

/** How far a press may travel and still count as a click rather than the start of a drag. */
export const CLICK_SLOP_PX = 4;

const TOGGLE_TYPE_SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘⇧L" : "Ctrl+Shift+L";

/**
 * The row's grip does double duty: dragging it moves the row, and clicking it
 * opens the row's menu. A menu trigger normally opens on mousedown, which is
 * also where a drag begins, so a mouse opens it on click instead -- and only
 * when the press stayed put. Keyboard presses arrive as clicks and open it as
 * usual.
 */
export function EntryHandle({
  kind,
  onSetKind,
}: {
  kind: EntryKind;
  onSetKind: (kind: EntryKind) => void;
}) {
  const [open, setOpen] = useState(false);
  const pressRef = useRef<{ x: number; y: number; wasOpen: boolean } | null>(null);
  const otherKind = kind === "task" ? "note" : "task";

  return (
    <Menu
      open={open}
      onOpenChange={(nextOpen, details) => {
        if (nextOpen && details.event.type === "mousedown") {
          details.cancel();
          return;
        }
        setOpen(nextOpen);
      }}
    >
      <MenuTrigger
        aria-label="Drag to move, or click for options"
        // Sortable reads this class to know where a drag may start.
        className="drag-handle absolute top-0 -left-3 flex h-8 w-6 cursor-grab items-center justify-center rounded-content text-text-muted opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 hover:text-text focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus-ring active:cursor-grabbing data-popup-open:opacity-100 motion-reduce:transition-none"
        onPointerDown={(event) => {
          pressRef.current = { x: event.clientX, y: event.clientY, wasOpen: open };
        }}
        onClick={(event) => {
          const press = pressRef.current;
          pressRef.current = null;
          // A click with no press behind it came from the keyboard, which the menu handles itself.
          if (!press || press.wasOpen) return;
          const travel = Math.max(
            Math.abs(event.clientX - press.x),
            Math.abs(event.clientY - press.y),
          );
          if (travel <= CLICK_SLOP_PX) setOpen(true);
        }}
      >
        <DotsSixVerticalIcon />
      </MenuTrigger>
      <MenuPopup side="bottom" align="start" sideOffset={4}>
        <MenuItem onClick={() => onSetKind(otherKind)}>
          {otherKind === "task" ? <CircleIcon /> : <DotIcon weight="bold" />}
          Convert to {otherKind}
          <kbd className="ml-auto font-sans text-micro text-text-disabled pointer-coarse:hidden">
            {TOGGLE_TYPE_SHORTCUT}
          </kbd>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

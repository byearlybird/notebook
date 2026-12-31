import {
  CalendarBlankIcon,
  CheckCircleIcon,
  CheckSquareIcon,
  CopyIcon,
  DotsThreeIcon,
  PushPinIcon,
  PushPinSlashIcon,
  SquareIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@byearlybird/ui";
import { useRef } from "react";
import type { TaskStatus } from "../libs/entries/entry-schema";
import { SHORTCUTS, shortcutLabel } from "../libs/entries/entry-keys";
import type { ToolName } from "../libs/entries/entry-keys";

export type EntryMenuActions = {
  onToggleStatus: () => void;
  onTogglePinned?: () => void;
  onMoveToDate?: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onSelect: () => void;
};

export function EntryMenu({
  status,
  pinned,
  disabled,
  actions,
}: {
  status: TaskStatus | null;
  pinned: boolean;
  disabled: boolean;
  actions: EntryMenuActions;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Back to the row's text, to go on typing. Some actions close the row, and then there is none.
  const rowInput = () =>
    triggerRef.current?.closest("[data-entry-row]")?.querySelector("textarea") ?? false;

  return (
    <Menu>
      <MenuTrigger
        ref={triggerRef}
        disabled={disabled}
        render={<Button intent="ghost" size="icon" aria-label="More actions" />}
      >
        <DotsThreeIcon weight="bold" />
      </MenuTrigger>
      <MenuPopup side="top" align="end" finalFocus={rowInput}>
        {status ? (
          <MenuItem onClick={actions.onToggleStatus}>
            {status === "complete" ? <SquareIcon /> : <CheckSquareIcon />}
            {status === "complete" ? "Reopen" : "Complete"}
            <ShortcutHint tool="complete" />
          </MenuItem>
        ) : null}
        <MenuItem disabled={!actions.onTogglePinned} onClick={actions.onTogglePinned}>
          {pinned ? <PushPinSlashIcon /> : <PushPinIcon />}
          {pinned ? "Unpin" : "Pin"}
          <ShortcutHint tool="pin" />
        </MenuItem>
        <MenuItem disabled={!actions.onMoveToDate} onClick={actions.onMoveToDate}>
          <CalendarBlankIcon />
          Move to date…
          <ShortcutHint tool="moveToDate" />
        </MenuItem>
        <MenuItem onClick={actions.onCopy}>
          <CopyIcon />
          Copy text
        </MenuItem>
        <MenuItem onClick={actions.onSelect}>
          <CheckCircleIcon />
          Select more…
          <ShortcutHint tool="select" />
        </MenuItem>
        <MenuSeparator />
        <MenuItem intent="danger" onClick={actions.onDelete}>
          <TrashIcon />
          Delete
          <ShortcutHint tool="deleteOpen" />
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function ShortcutHint({ tool }: { tool: ToolName }) {
  return (
    <kbd className="ms-auto ps-6 font-sans text-caption text-text-disabled pointer-coarse:hidden">
      {shortcutLabel(SHORTCUTS[tool])}
    </kbd>
  );
}

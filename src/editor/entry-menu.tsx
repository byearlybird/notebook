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
import { Button } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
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

/**
 * Not the library's Menu, which takes focus as it opens: that closes an iPhone's keyboard, and the
 * row and this toolbar with it. In here the toolbar keeps every press from moving focus.
 */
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
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function closeOnPressOutside(event: PointerEvent) {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    function closeOnKey(event: KeyboardEvent) {
      setOpen(false);
      if (event.key !== "Escape") return;
      // Escape in the row's text would otherwise also select the row.
      event.preventDefault();
      event.stopPropagation();
    }
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", closeOnPressOutside, true);
    document.addEventListener("keydown", closeOnKey, true);
    // A touch keyboard often sends no key press, only the edit.
    document.addEventListener("input", close, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnPressOutside, true);
      document.removeEventListener("keydown", closeOnKey, true);
      document.removeEventListener("input", close, true);
    };
  }, [open]);

  const closing = (action: (() => void) | undefined) =>
    action &&
    (() => {
      setOpen(false);
      action();
    });

  return (
    <div ref={menuRef} className="relative">
      <Button
        intent="ghost"
        size="icon"
        aria-label="More actions"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <DotsThreeIcon weight="bold" />
      </Button>
      {open ? (
        <div
          role="group"
          aria-label="Entry actions"
          className="absolute right-0 bottom-full mb-3 max-h-[calc(100dvh-var(--keyboard-inset,0px)-env(safe-area-inset-top)-5rem)] w-max min-w-45 overflow-y-auto rounded-content border border-vellum-edge bg-surface p-1 shadow-float"
        >
          {status ? (
            <MenuAction tool="complete" onClick={closing(actions.onToggleStatus)}>
              {status === "complete" ? <SquareIcon /> : <CheckSquareIcon />}
              {status === "complete" ? "Reopen" : "Complete"}
            </MenuAction>
          ) : null}
          <MenuAction tool="pin" onClick={closing(actions.onTogglePinned)}>
            {pinned ? <PushPinSlashIcon /> : <PushPinIcon />}
            {pinned ? "Unpin" : "Pin"}
          </MenuAction>
          <MenuAction tool="moveToDate" onClick={closing(actions.onMoveToDate)}>
            <CalendarBlankIcon />
            Move to date…
          </MenuAction>
          <MenuAction onClick={closing(actions.onCopy)}>
            <CopyIcon />
            Copy text
          </MenuAction>
          <MenuAction tool="select" onClick={closing(actions.onSelect)}>
            <CheckCircleIcon />
            Select more…
          </MenuAction>
          <div className="-mx-1 my-1 h-px bg-border" />
          <MenuAction tool="deleteOpen" intent="danger" onClick={closing(actions.onDelete)}>
            <TrashIcon />
            Delete
          </MenuAction>
        </div>
      ) : null}
    </div>
  );
}

const menuAction = cva(
  "flex min-h-9 w-full cursor-default items-center gap-3 rounded-detail px-3 text-control select-none focus-visible:outline-2 focus-visible:outline-focus-ring aria-disabled:text-text-disabled pointer-coarse:min-h-11 [&>svg]:size-4",
  {
    variants: {
      intent: {
        default: "text-text not-aria-disabled:hover:bg-surface-hover [&>svg]:text-text-muted",
        danger: "text-danger hover:bg-danger hover:text-on-fill",
      },
    },
    defaultVariants: { intent: "default" },
  },
);

function MenuAction({
  tool,
  intent,
  onClick,
  children,
}: VariantProps<typeof menuAction> & {
  tool?: ToolName;
  onClick: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    // Not `disabled`, which would let the press through to move focus.
    <button
      type="button"
      aria-disabled={!onClick}
      className={menuAction({ intent })}
      onClick={onClick}
    >
      {children}
      {tool ? (
        <kbd className="ms-auto ps-6 font-sans text-caption text-text-disabled pointer-coarse:hidden">
          {shortcutLabel(SHORTCUTS[tool])}
        </kbd>
      ) : null}
    </button>
  );
}

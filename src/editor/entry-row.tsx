import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import type { MouseEvent, ReactNode } from "react";
import { KIND_LABEL } from "../libs/entries/entry-model";
import type { Entry } from "../libs/entries/entry-schema";
import { offsetUnderPoint, selectedOffsets } from "./text-offsets";
import type { Caret, EntryCommand } from "../libs/entries/entry-commands";
import type { RichText } from "../libs/entries/rich-text";
import { platform } from "../platform/platform";
import { EntryInput } from "./entry-input";
import { EntryText } from "./entry-text";

/**
 * Shared by the input and the display so the text keeps its metrics -- and a
 * completed row keeps its muted colour -- the moment you click into a row.
 */
const entryText = cva("col-start-1 row-start-1 w-full py-1 text-body", {
  variants: {
    status: {
      complete: "text-text-muted",
      incomplete: "",
    },
  },
  defaultVariants: { status: "incomplete" },
});

export function EntryRow({
  entry,
  text,
  treeHeight,
  caret,
  selected,
  selecting,
  nestRoom,
  dispatch,
  glyph,
  foldButton,
  pinButton,
  toolbar,
  children,
}: {
  entry: Entry;
  text: RichText;
  treeHeight: number;
  caret: Caret | null;
  selected: boolean;
  selecting: boolean;
  nestRoom: number;
  dispatch: (command: EntryCommand) => boolean;
  glyph: ReactNode;
  foldButton?: ReactNode;
  pinButton?: ReactNode;
  /** Shown while the row is open, around the tools for its text. */
  toolbar: (styleTools: ReactNode) => ReactNode;
  children?: ReactNode;
}) {
  const { id, kind } = entry;
  const status = entry.kind === "task" ? entry.status : "incomplete";

  /** While rows are selected a plain press adds or removes one; ⌘ starts a selection without a hold. */
  function selectionPress(event: MouseEvent): EntryCommand | null {
    // React also sends presses in the menus and dialogs opened from the row.
    const isInRow = event.target instanceof Node && event.currentTarget.contains(event.target);
    if (!isInRow) return null;
    const isInEditor =
      event.target instanceof Element &&
      event.target.closest("[contenteditable], [role=toolbar]") !== null;
    if (isInEditor) return null;
    if (event.shiftKey) return { kind: "selectTo", id };
    return selecting || event.metaKey ? { kind: "toggleSelected", id } : null;
  }

  return (
    <li data-id={id} data-entry-row data-tree-height={treeHeight} className="mt-1 -mx-2 first:mt-0">
      <div
        data-selected={selected ? "" : undefined}
        data-selecting={selecting ? "" : undefined}
        // Captured, so the text, checkbox and chevron under the press don't act on it as well.
        onMouseDownCapture={(event) => {
          // Shift would otherwise select the text between, and the open row lose focus and close.
          if (selectionPress(event)) event.preventDefault();
        }}
        onClickCapture={(event) => {
          const command = selectionPress(event);
          if (!command) return;
          event.stopPropagation();
          // A link would otherwise open.
          event.preventDefault();
          dispatch(command);
        }}
        className="flex items-start gap-2 rounded-detail pl-2 transition-colors motion-reduce:transition-none data-selected:bg-accent/15 data-selecting:**:cursor-default [.drag-chosen>&]:bg-surface-hover"
      >
        {glyph}

        <div className="grid min-w-0 flex-1 grid-cols-1 items-start px-1">
          {caret ? (
            <EntryInput
              entry={entry}
              text={text}
              caret={caret}
              nestRoom={nestRoom}
              dispatch={dispatch}
              toolbar={toolbar}
              className={entryText({
                status,
                className:
                  "whitespace-pre-wrap wrap-anywhere outline-none before:pointer-events-none before:float-left before:h-0 before:text-text-disabled before:content-[attr(data-placeholder)] pointer-coarse:scroll-mb-20",
              })}
            />
          ) : (
            <p
              className={entryText({
                status,
                // A long press lifts the row to drag, so it can't also select text or open the iOS callout.
                className:
                  "cursor-text whitespace-pre-wrap wrap-anywhere pointer-fine:select-text pointer-coarse:[-webkit-touch-callout:none]",
              })}
              // The input sets the text exactly as this does, so offsets in one hold in the other.
              onClick={(event) => {
                const dragged = selectedOffsets(event.currentTarget);
                const link = event.target instanceof Element ? event.target.closest("a") : null;
                if (link) event.preventDefault();
                if (link && !dragged) {
                  platform.openURL(link.href);
                  return;
                }
                const offset =
                  offsetUnderPoint(event.currentTarget, event.clientX, event.clientY) ??
                  text.text.length;
                const range = dragged ?? { start: offset, end: offset };
                dispatch({ kind: "open", id, caret: { kind: "range", ...range } });
              }}
            >
              <EntryText text={text} />
              {foldButton}
            </p>
          )}
          {/* The button can't go inside editable text, so a hidden copy laid over it holds the button. */}
          {caret && foldButton ? (
            <p
              className={entryText({
                status,
                className: "pointer-events-none whitespace-pre-wrap wrap-anywhere",
              })}
            >
              <span className="invisible">
                {text.text ? <EntryText text={text} /> : KIND_LABEL[kind]}
              </span>
              <span className="pointer-events-auto">{foldButton}</span>
            </p>
          ) : null}
        </div>

        {selecting ? (
          <button
            type="button"
            aria-label="Select"
            aria-pressed={selected}
            className="mt-1.5 mr-2 shrink-0 text-text-muted aria-pressed:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            {selected ? (
              <CheckCircleIcon weight="fill" className="size-5" />
            ) : (
              <CircleIcon className="size-5" />
            )}
          </button>
        ) : (
          pinButton
        )}
      </div>

      {/* pr-2 takes back the -mx-2 each nested row bleeds out by, so deeper rows don't push past the right edge. */}
      {children ? <div className="mt-1 pr-2 pl-8">{children}</div> : null}
    </li>
  );
}

import {
  ArrowsInLineVerticalIcon,
  ArrowsOutLineVerticalIcon,
  CalendarBlankIcon,
  CheckCircleIcon,
  CheckIcon,
  CopyIcon,
  CircleHalfIcon,
  NoteIcon,
  PushPinIcon,
  PushPinSlashIcon,
  TextIndentIcon,
  TextOutdentIcon,
  TrashIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { ToggleGroup, ToggleGroupItem, TooltipProvider } from "@studio/ui";
import { cva } from "class-variance-authority";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import type { Content } from "../entries/entry-model.ts";
import type { EntryKind } from "../entries/entry-schema.ts";
import type { EntryTools } from "./entry-keys.ts";
import { ToolButton, ToolTooltip } from "./tool-button.tsx";
import { useKeyboardInsetPx } from "./use-keyboard-inset.ts";

/** The toolbar floats clear of the keyboard rather than docking to it. */
const FLOAT_GAP_PX = 8;

/** How far in from a clipped edge the scrolling actions fade, hinting there's more. */
const SCROLL_FADE_PX = 40;

/** How long the copy button shows its check before going back to the copy icon. */
const COPIED_FEEDBACK_MS = 1500;

/**
 * A touch keyboard can't send the row's shortcuts and covers the bottom of the
 * screen, so there the toolbar spans the width just above it. Elsewhere it
 * floats at the bottom of the window, as wide as its buttons, above the tab bar
 * on a narrow window and centred under the days on a wide one -- anchored to
 * `--notes-column` (`WeekView`), so a row edited in the sidebar's Pinned gets it
 * there too. Where anchoring isn't supported it centres in the window instead.
 * Spanning the width, a task's eight buttons only fit a 375px phone with
 * tighter gaps.
 */
const toolbar = cva(
  "z-40 flex items-center rounded-control border border-border bg-surface p-1 shadow-xl",
  {
    variants: {
      placement: {
        aboveKeyboard: "fixed inset-x-2 gap-0.5",
        floating:
          "fixed bottom-6 left-1/2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-1 [position-anchor:--notes-column] max-lg:bottom-(--tab-bar-clearance) lg:left-[anchor(center)]",
      },
    },
  },
);

/** Read once, like Sortable's setup: a device doesn't swap its primary pointer mid-session. */
const IS_COARSE_POINTER = window.matchMedia("(pointer: coarse)").matches;

/**
 * Leaving the textarea commits the row, so a press on the toolbar must not take
 * focus from it. Set once on the bar: mousedown bubbles from every button, and
 * the browser moves focus only after the whole dispatch.
 */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

function Divider() {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="mx-1 h-5 w-px shrink-0 bg-border pointer-coarse:mx-0"
    />
  );
}

/**
 * The row's actions as buttons, each with a tooltip naming its shortcut
 * (`SHORTCUTS`). The kinds lead and the kind's own tools end the bar, and
 * neither moves; the general actions between them scroll when they don't fit.
 */
export function EntryToolbar({
  content,
  collapsed,
  pinned,
  tools,
  extra,
}: {
  content: Content;
  collapsed: boolean;
  pinned: boolean;
  tools: EntryTools;
  /** A tool only some rows offer, shown at the end. */
  extra?: ReactNode;
}) {
  const keyboardInsetPx = useKeyboardInsetPx();
  const {
    onSetKind,
    onIndent,
    onOutdent,
    onSetCollapsed,
    onTogglePinned,
    onDelete,
    onToggleStatus,
  } = tools;

  return (
    <TooltipProvider>
      <div
        role="toolbar"
        aria-label="Entry tools"
        className={toolbar({ placement: IS_COARSE_POINTER ? "aboveKeyboard" : "floating" })}
        style={IS_COARSE_POINTER ? { bottom: keyboardInsetPx + FLOAT_GAP_PX } : undefined}
        onMouseDown={keepFocus}
      >
        <ToggleGroup<EntryKind>
          aria-label="Entry type"
          value={[content.kind]}
          onValueChange={([nextKind]) => {
            // Pressing the pressed kind again empties the group; a row always has a kind.
            if (nextKind) onSetKind(nextKind);
          }}
        >
          <ToolTooltip tool="note" label="Note">
            <ToggleGroupItem aria-label="Note" value="note">
              <NoteIcon />
            </ToggleGroupItem>
          </ToolTooltip>
          <ToolTooltip tool="task" label="Task">
            <ToggleGroupItem aria-label="Task" value="task">
              <CheckCircleIcon />
            </ToggleGroupItem>
          </ToolTooltip>
          <ToolTooltip tool="mood" label="Mood">
            <ToggleGroupItem aria-label="Mood" value="mood">
              <CircleHalfIcon className="rotate-90" />
            </ToggleGroupItem>
          </ToolTooltip>
        </ToggleGroup>
        <Divider />
        <ScrollingActions>
          <ToolButton tool="outdent" label="Outdent" onClick={onOutdent}>
            <TextOutdentIcon />
          </ToolButton>
          <ToolButton tool="indent" label="Indent" onClick={onIndent}>
            <TextIndentIcon />
          </ToolButton>
          {/* The label says what a press does, as the shortcut in its tooltip does. */}
          <ToolButton
            tool={collapsed ? "unfold" : "fold"}
            label={collapsed ? "Unfold children" : "Fold children"}
            onClick={onSetCollapsed && (() => onSetCollapsed(!collapsed))}
          >
            {collapsed ? <ArrowsOutLineVerticalIcon /> : <ArrowsInLineVerticalIcon />}
          </ToolButton>
          <ToolButton
            tool="pin"
            label={pinned ? "Unpin" : "Pin"}
            aria-pressed={pinned}
            onClick={onTogglePinned}
          >
            {pinned ? <PushPinSlashIcon /> : <PushPinIcon />}
          </ToolButton>
          <ToolButton tool="moveToDate" label="Move to date" onClick={tools.onMoveToDate}>
            <CalendarBlankIcon />
          </ToolButton>
          <CopyButton onCopy={tools.onCopy} />
          <ToolButton tool="delete" label="Delete" onClick={onDelete}>
            <TrashIcon />
          </ToolButton>
        </ScrollingActions>
        {extra ? (
          <>
            <Divider />
            {extra}
          </>
        ) : null}
        {content.kind === "task" ? (
          <>
            <Divider />
            <ToolButton
              tool="complete"
              label="Complete task"
              aria-pressed={content.status === "complete"}
              onClick={() => onToggleStatus("complete")}
            >
              <CheckCircleIcon weight={content.status === "complete" ? "fill" : "regular"} />
            </ToolButton>
            <ToolButton
              tool="cancel"
              label="Cancel task"
              aria-pressed={content.status === "cancelled"}
              onClick={() => onToggleStatus("cancelled")}
            >
              <XCircleIcon weight={content.status === "cancelled" ? "fill" : "regular"} />
            </ToolButton>
          </>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

/**
 * Scrolls sideways when its actions don't fit, fading whichever edge has more
 * behind it -- a phone's width can otherwise cut exactly between two buttons,
 * leaving nothing to say the row scrolls.
 */
function ScrollingActions({ children }: { children: ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState({ start: false, end: false });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const measure = () => {
      const { scrollLeft, scrollWidth, clientWidth } = scroller;
      setClipped({ start: scrollLeft > 0, end: scrollLeft + clientWidth < scrollWidth - 1 });
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(scroller);
    scroller.addEventListener("scroll", measure, { passive: true });
    return () => {
      resizeObserver.disconnect();
      scroller.removeEventListener("scroll", measure);
    };
  }, []);

  const startStop = clipped.start ? `${SCROLL_FADE_PX}px` : "0px";
  const endStop = clipped.end ? `calc(100% - ${SCROLL_FADE_PX}px)` : "100%";
  const fade: CSSProperties | undefined =
    clipped.start || clipped.end
      ? {
          maskImage: `linear-gradient(to right, transparent, black ${startStop}, black ${endStop}, transparent)`,
        }
      : undefined;

  return (
    // The padding, taken back by the margin, keeps focus rings clear of the scroll clip.
    <div
      ref={scrollerRef}
      className="-m-1 flex min-w-0 flex-1 items-center gap-[inherit] overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={fade}
    >
      {children}
    </div>
  );
}

/** Copies the entry; a check confirms it. */
function CopyButton({ onCopy }: { onCopy?: () => Promise<boolean> }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <ToolButton
      tool="copy"
      label={copied ? "Copied" : "Copy text"}
      onClick={onCopy && (() => void onCopy().then(setCopied))}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </ToolButton>
  );
}

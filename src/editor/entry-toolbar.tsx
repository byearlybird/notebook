import { useStore } from "@nanostores/react";
import {
  CalendarBlankIcon,
  CheckIcon,
  CheckCircleIcon,
  CopyIcon,
  ArrowsInLineVerticalIcon,
  TextOutdentIcon,
  TextIndentIcon,
  PushPinIcon,
  PushPinSlashIcon,
  NoteIcon,
  TrashIcon,
  ArrowsOutLineVerticalIcon,
} from "@phosphor-icons/react";
import { isCoarsePointer, ToggleGroup, ToggleGroupItem, TooltipProvider } from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import type { Content } from "../libs/entries/entry-model";
import type { EntryKind } from "../libs/entries/entry-schema";
import { ToolButton, ToolTooltip } from "./tool-button";
import { $keyboardInsetPx } from "../shared/keyboard-inset";

export type EntryTools = {
  onSetKind: (kind: EntryKind) => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  onSetCollapsed?: (collapsed: boolean) => void;
  onTogglePinned?: () => void;
  onMoveToDate?: () => void;
  onCopy?: () => Promise<boolean>;
  onDelete?: () => void;
};

const SCROLL_FADE_PX = 40;

const COPIED_FEEDBACK_MS = 1500;

/**
 * A touch keyboard covers the bottom of the screen, so there the toolbar docks on it. The vellum
 * carries on below the strip (`after:`), under the see-through bar Safari puts on the keyboard in a
 * browser tab, where the page would otherwise show through. Docked, tighter gaps show more of its
 * buttons on a 375px phone. Elsewhere it is anchored to `--notes-column` (`WeekView`), or
 * centred in the window where anchoring isn't supported.
 */
const toolbar = cva("z-40 flex items-center border-vellum-edge vellum shadow-float", {
  variants: {
    placement: {
      docked:
        "fixed inset-x-0 gap-0.5 rounded-t-overlay border-t px-2 pt-2 pb-1 after:absolute after:inset-x-0 after:top-full after:h-30 after:bg-vellum after:content-['']",
      floating:
        "fixed bottom-6 left-1/2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-1 rounded-control border p-1 [position-anchor:--notes-column] max-md:bottom-(--tab-bar-clearance) md:left-[anchor(center)]",
    },
  },
});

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

export function EntryToolbar({
  content,
  collapsed,
  pinned,
  tools,
}: {
  content: Content;
  collapsed: boolean;
  pinned: boolean;
  tools: EntryTools;
}) {
  const keyboardInsetPx = useStore($keyboardInsetPx);
  const { onSetKind, onIndent, onOutdent, onSetCollapsed, onTogglePinned, onDelete } = tools;

  const docked = isCoarsePointer();
  return (
    <TooltipProvider>
      <div
        role="toolbar"
        aria-label="Entry tools"
        className={toolbar({ placement: docked ? "docked" : "floating" })}
        style={docked ? { bottom: keyboardInsetPx } : undefined}
        onMouseDown={keepFocus}
      >
        <ToggleGroup<EntryKind>
          aria-label="Entry type"
          value={[content.kind]}
          onValueChange={([nextKind]) => {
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
        </ToggleGroup>
        <Divider />
        <ScrollingActions>
          <ToolButton tool="outdent" label="Outdent" onClick={onOutdent}>
            <TextOutdentIcon />
          </ToolButton>
          <ToolButton tool="indent" label="Indent" onClick={onIndent}>
            <TextIndentIcon />
          </ToolButton>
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
      </div>
    </TooltipProvider>
  );
}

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

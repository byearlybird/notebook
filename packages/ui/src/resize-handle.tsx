import { cx } from "class-variance-authority";
import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

const KEY_STEP_PX = 16;

export interface ResizeHandleProps {
  label: string;
  widthPx: number;
  minWidthPx: number;
  maxWidthPx: number;
  defaultWidthPx: number;
  onWidthChange: (widthPx: number) => void;
  className?: string;
}

/** Laid over the right edge of its parent, which must be positioned. */
export function ResizeHandle({
  label,
  widthPx,
  minWidthPx,
  maxWidthPx,
  defaultWidthPx,
  onWidthChange,
  className,
}: ResizeHandleProps) {
  const dragStart = useRef<{ pointerX: number; widthPx: number } | null>(null);
  const clamp = (next: number) => Math.round(Math.min(maxWidthPx, Math.max(minWidthPx, next)));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    dragStart.current = { pointerX: event.clientX, widthPx };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragStart.current;
    if (!start) return;
    onWidthChange(clamp(start.widthPx + event.clientX - start.pointerX));
  };

  const onPointerEnd = () => {
    dragStart.current = null;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = keyTarget(event.key);
    if (next === null) return;
    event.preventDefault();
    onWidthChange(clamp(next));
  };

  const keyTarget = (key: string): number | null => {
    switch (key) {
      case "ArrowLeft":
        return widthPx - KEY_STEP_PX;
      case "ArrowRight":
        return widthPx + KEY_STEP_PX;
      case "Home":
        return minWidthPx;
      case "End":
        return maxWidthPx;
      default:
        return null;
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={widthPx}
      aria-valuemin={minWidthPx}
      aria-valuemax={maxWidthPx}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDoubleClick={() => onWidthChange(clamp(defaultWidthPx))}
      onKeyDown={onKeyDown}
      className={cx(
        "group absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none",
        className,
      )}
    >
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors duration-150 group-hover:bg-border-strong group-focus-visible:bg-focus-ring group-active:bg-border-strong motion-reduce:transition-none" />
    </div>
  );
}

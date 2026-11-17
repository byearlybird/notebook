import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useCallback, useRef } from "react";
import type { ReactNode } from "react";

import { DialogBackdrop } from "./dialog";
import { optionVariants } from "./popup";

export interface SearchPaletteProps<Item> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once the palette has finished opening or closing, its transition over */
  onOpenChangeComplete?: (open: boolean) => void;
  /** Names the dialog and its input, and is the input's placeholder */
  label: string;
  search: string;
  onSearchChange: (search: string) => void;
  /** What the search found, already filtered and in order; the palette filters nothing */
  items: readonly Item[];
  /** Tells items apart; stable across renders */
  itemKey: (item: Item) => string;
  renderItem: (item: Item) => ReactNode;
  /** Called with the item clicked, or highlighted when Enter is pressed; closing is the caller's */
  onChoose: (item: Item) => void;
  /** Names what the list holds, above it, when that isn't plainly what was searched for */
  heading?: ReactNode;
  /** Shown under the list, whatever it holds: an empty state, a count, a hint */
  children?: ReactNode;
}

/**
 * A search that opens over the app, near the top of the screen so a touch
 * keyboard leaves its results in view: an input, and under it what the search
 * found, walked with the arrow keys and chosen with Enter. The caller does the
 * searching and hands in the results. Keep it mounted and set `open`: one
 * mounted already open, or unmounted to close, has no transition to play.
 */
export function SearchPalette<Item>({
  open,
  onOpenChange,
  onOpenChangeComplete,
  label,
  search,
  onSearchChange,
  items,
  itemKey,
  renderItem,
  onChoose,
  heading,
  children,
}: SearchPaletteProps<Item>) {
  const inputRef = useRef<HTMLInputElement>(null);
  // The dialog moves focus a frame after it opens, and iOS raises the keyboard only for focus
  // that lands within the tap. Mounting is within it, so the input takes focus as it mounts.
  const focusInput = useCallback((input: HTMLInputElement | null) => {
    inputRef.current = input;
    input?.focus();
  }, []);

  return (
    <BaseDialog.Root
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(nowOpen) => {
        // Reopened with the last search still there, typing replaces it. Selected only once the
        // palette has settled, so the highlight doesn't flash on while it is still arriving.
        if (nowOpen) inputRef.current?.select();
        onOpenChangeComplete?.(nowOpen);
      }}
    >
      <BaseDialog.Portal>
        <DialogBackdrop />
        <BaseDialog.Popup
          aria-label={label}
          // It fades and slides but never scales: text shimmers while it is scaled.
          // Named outright: opened by touch, a dialog would move focus to its popup to keep
          // the keyboard down, and here the keyboard is the point.
          initialFocus={inputRef}
          className="fixed top-[max(calc(var(--safe-top,0px)+0.75rem),12dvh)] left-1/2 max-md:top-[max(calc(var(--safe-top,0px)+0.75rem),7dvh)] z-60 flex max-h-[min(32rem,calc(100dvh-var(--safe-top,0px)-1.5rem))] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col overflow-hidden rounded-3xl border border-vellum-edge bg-vellum-opaque text-text shadow-float outline-none transition-[opacity,translate] duration-250 ease-drawer data-ending-style:-translate-y-1 data-ending-style:opacity-0 data-ending-style:duration-150 data-ending-style:ease-in data-starting-style:-translate-y-3 data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          {/* inline and open: the list is part of the dialog, not a popup of its own. */}
          <Autocomplete.Root
            inline
            open
            mode="none"
            autoHighlight="always"
            items={items}
            value={search}
            onValueChange={onSearchChange}
          >
            <div className="flex shrink-0 items-center gap-3 border-b border-border px-4">
              <MagnifyingGlassIcon aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
              <Autocomplete.Input
                ref={focusInput}
                aria-label={label}
                placeholder={label}
                className="h-14 min-w-0 flex-1 bg-transparent text-body text-text caret-accent outline-none placeholder:text-text-disabled"
              />
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              {heading ? (
                <p className="px-4 pt-3 pb-1 text-caption font-bold text-text-muted">{heading}</p>
              ) : null}
              <Autocomplete.List className="p-1 empty:hidden">
                {(item: Item) => (
                  <Autocomplete.Item
                    key={itemKey(item)}
                    value={item}
                    onClick={() => onChoose(item)}
                    // Rounder than menu rows so the highlight sits concentric
                    // in the palette's rounded-3xl panel; `!` because cva
                    // doesn't merge away optionVariants' rounded-detail.
                    className={optionVariants({ className: "rounded-2xl! py-2" })}
                  >
                    {renderItem(item)}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
              {children}
            </div>
          </Autocomplete.Root>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

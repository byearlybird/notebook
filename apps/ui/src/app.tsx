import { ListIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { Button, Drawer, DrawerPopup, DrawerTitle, DrawerTrigger, EmptyState } from "@studio/ui";
import { useState, useSyncExternalStore } from "react";

import { previews } from "./previews";
import type { Preview } from "./previews";

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readHash() {
  return window.location.hash.slice(1);
}

interface ComponentLinksProps {
  current: Preview | undefined;
  onNavigate?: () => void;
}

function ComponentLinks({ current, onNavigate }: ComponentLinksProps) {
  return previews.map((preview) => (
    <a
      key={preview.slug}
      aria-current={preview === current ? "page" : undefined}
      className="rounded-content px-3 py-1.5 text-control text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-[current=page]:bg-surface-hover aria-[current=page]:text-text"
      href={`#${preview.slug}`}
      onClick={onNavigate}
    >
      {preview.title}
    </a>
  ));
}

export function App() {
  // The hash is the route, so a reload or a shared link lands on the same component.
  const slug = useSyncExternalStore(subscribeToHash, readHash);
  const current = previews.find((preview) => preview.slug === slug) ?? previews[0];
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <div className="flex h-full flex-col md:flex-row">
      <nav
        aria-label="Components"
        className="hidden h-full w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-e border-border bg-surface px-3 py-6 md:flex"
      >
        <p className="mb-3 px-3 font-display text-caption font-medium text-text-muted uppercase">
          Components
        </p>
        <ComponentLinks current={current} />
      </nav>

      {/* Below md the sidebar gives way to a bar with the component's name and a picker. */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-surface py-2 ps-4 pe-2 md:hidden">
        <p aria-hidden className="truncate font-display text-heading text-text">
          {current?.title}
        </p>
        <Drawer side="bottom" open={pickerOpen} onOpenChange={setPickerOpen}>
          <DrawerTrigger render={<Button aria-label="Components" intent="ghost" size="icon" />}>
            <ListIcon />
          </DrawerTrigger>
          <DrawerPopup>
            <DrawerTitle>Components</DrawerTitle>
            <nav aria-label="Components" className="-mx-3 flex flex-col gap-0.5">
              <ComponentLinks current={current} onNavigate={() => setPickerOpen(false)} />
            </nav>
          </DrawerPopup>
        </Drawer>
      </header>

      {/* Keyed by route so each component opens scrolled to its top. */}
      <main
        key={current?.slug}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-6 md:px-10 md:py-10"
      >
        {current ? (
          <div className="mx-auto max-w-3xl">
            {/* The bar already shows the name on small screens. */}
            <h1 className="font-display text-title text-text max-md:sr-only">{current.title}</h1>
            {current.stories.map(({ Component, name, title }) => (
              <section
                key={name}
                aria-labelledby={`story-${name}`}
                className="mt-10 max-md:first-of-type:mt-0"
              >
                <h2
                  id={`story-${name}`}
                  className="font-display text-caption font-medium text-text-muted uppercase"
                >
                  {title}
                </h2>
                {/* A story wider than the screen scrolls inside its frame, not the page. */}
                <div className="mt-3 overflow-x-auto rounded-content border border-border p-4 md:p-8">
                  <Component />
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="flex min-h-full flex-col">
            <EmptyState
              icon={SquaresFourIcon}
              title="No previews yet."
              detail={
                <>
                  Add a <code>*.preview.tsx</code> to <code>packages/ui/previews</code>.
                </>
              }
            />
          </div>
        )}
      </main>
    </div>
  );
}

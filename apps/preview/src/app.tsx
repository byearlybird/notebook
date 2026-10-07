import { useSyncExternalStore } from "react";

import { previews } from "./previews.ts";

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readHash() {
  return window.location.hash.slice(1);
}

export function App() {
  // The hash is the route, so a reload or a shared link lands on the same component.
  const slug = useSyncExternalStore(subscribeToHash, readHash);
  const current = previews.find((preview) => preview.slug === slug) ?? previews[0];

  return (
    <div className="flex h-full">
      <nav
        aria-label="Components"
        className="flex h-full w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-e border-border bg-surface px-3 py-6"
      >
        <p className="mb-3 px-3 font-display text-caption font-medium text-text-muted uppercase">
          Components
        </p>
        {previews.map((preview) => (
          <a
            key={preview.slug}
            aria-current={preview === current ? "page" : undefined}
            className="rounded-content px-3 py-1.5 text-control text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-[current=page]:bg-surface-hover aria-[current=page]:text-text"
            href={`#${preview.slug}`}
          >
            {preview.title}
          </a>
        ))}
      </nav>

      {/* Keyed by route so each component opens scrolled to its top. */}
      <main key={current?.slug} className="min-w-0 flex-1 overflow-y-auto px-10 py-10">
        {current ? (
          <div className="mx-auto max-w-3xl">
            <h1 className="font-display text-title text-text">{current.title}</h1>
            {current.stories.map(({ Component, name, title }) => (
              <section key={name} aria-labelledby={`story-${name}`} className="mt-10">
                <h2
                  id={`story-${name}`}
                  className="font-display text-caption font-medium text-text-muted uppercase"
                >
                  {title}
                </h2>
                <div className="mt-3 rounded-content border border-border p-8">
                  <Component />
                </div>
              </section>
            ))}
          </div>
        ) : (
          <p className="text-text-muted">
            No previews yet. Add a <code>*.preview.tsx</code> to <code>packages/ui/previews</code>.
          </p>
        )}
      </main>
    </div>
  );
}

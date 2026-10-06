import { useStore } from "@nanostores/react";
import { getPagePath } from "@nanostores/router";
import { lazy, Suspense } from "react";
import { $router } from "./router.ts";

const DailyNotesView = lazy(async () => {
  const module = await import("./daily-notes-view.tsx");
  return { default: module.DailyNotesView };
});

export function App() {
  const page = useStore($router);

  return (
    <div className="flex h-full overflow-hidden">
      {page?.route === "dailyNotes" ? (
        <Suspense fallback={null}>
          <DailyNotesView />
        </Suspense>
      ) : (
        <main className="min-w-0 flex-1 bg-bg px-6 pt-14 pb-8">
          <h1 className="font-display text-title text-text">Page not found</h1>
          <a
            className="mt-3 inline-block text-label text-accent hover:text-accent-hover"
            href={getPagePath($router, "dailyNotes")}
          >
            Return to Daily notes
          </a>
        </main>
      )}
    </div>
  );
}

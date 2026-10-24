import { defineConfig } from "vite-plus";

export default defineConfig({
  // The database's tests run on plain Node, with fake-indexeddb for its IndexedDB backend and a real relay for sync.
  // The session's run against fakes of the server, each file asking for a DOM from happy-dom for the browser's
  // storage APIs; Vitest ignores projects nested in a package's config, so one project serves both.
  test: {
    name: "client",
    include: ["src/**/*.test.ts"],
    environmentOptions: { happyDOM: { url: "http://localhost:3000" } },
  },
});

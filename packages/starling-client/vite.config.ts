import { defineConfig } from "vite-plus";

const inBun = "Bun" in globalThis;

export default defineConfig({
  // The database's tests run on plain Node, with SQLite in memory and a real relay for sync.
  // The session's run against fakes of the server, each file asking for a DOM from happy-dom for the browser's
  // storage APIs; Vitest ignores projects nested in a package's config, so one project serves both.
  // `bunStorage`'s run only when `pnpm test:bun` runs Vitest in Bun, which alone has `bun:sqlite`.
  test: {
    name: "client",
    include: [inBun ? "src/**/*.bun.test.ts" : "src/**/*.test.ts"],
    exclude: inBun ? [] : ["src/**/*.bun.test.ts"],
    environmentOptions: { happyDOM: { url: "http://localhost:3000" } },
  },
});

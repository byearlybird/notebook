import { defineConfig } from "vite-plus";

export default defineConfig({
  // On plain Node, with the notebook's data in SQLite in memory.
  test: { name: "notebook-core", include: ["tests/**/*.test.ts"] },
});

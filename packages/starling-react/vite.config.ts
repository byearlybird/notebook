import { defineConfig } from "vite-plus";

export default defineConfig({
  // Components render into happy-dom's DOM.
  test: { name: "react", include: ["src/**/*.test.{ts,tsx}"], environment: "happy-dom" },
});

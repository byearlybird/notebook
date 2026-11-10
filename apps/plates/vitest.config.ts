import { defineConfig } from "vite-plus";

// Without this file Vitest would read vite.config.ts and run the tests through the Cloudflare plugin.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
  },
});

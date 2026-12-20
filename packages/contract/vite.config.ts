import { defineConfig } from "vite-plus";

export default defineConfig({
  test: { name: "protocol", include: ["src/**/*.test.ts"], passWithNoTests: true },
});

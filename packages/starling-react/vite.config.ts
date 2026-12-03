import { defineConfig } from "vite-plus";

export default defineConfig({
  test: { name: "react", include: ["src/**/*.test.{ts,tsx}"], environment: "happy-dom" },
});

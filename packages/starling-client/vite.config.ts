import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "client",
    include: ["src/**/*.test.ts"],
    environmentOptions: { happyDOM: { url: "http://localhost:3000" } },
  },
});

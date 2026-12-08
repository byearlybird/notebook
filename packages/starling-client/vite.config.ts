import { defineConfig } from "vite-plus";

export default defineConfig({
  // The tests run against fakes of the server, each file asking for a DOM from happy-dom for the
  // browser's storage APIs.
  test: {
    name: "client",
    include: ["src/**/*.test.ts"],
    environmentOptions: { happyDOM: { url: "http://localhost:3000" } },
  },
});

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig, lazyPlugins } from "vite-plus";

// Absolute, so they hold whichever directory Vitest runs this file from.
const path = (relative: string) => new URL(relative, import.meta.url).pathname;

export default defineConfig({
  // Tests named *.worker.test.ts run inside workerd, with the test Worker's bindings and the accounts schema applied.
  // The relay's tests use the same Worker, whose spaces compact after a few entries.
  plugins: lazyPlugins(() => [
    cloudflareTest(async () => ({
      wrangler: { configPath: path("wrangler.jsonc") },
      miniflare: { bindings: { ACCOUNTS_MIGRATIONS: await readD1Migrations(path("migrations")) } },
    })),
  ]),
  test: {
    name: "server",
    include: ["src/**/*.worker.test.ts"],
    setupFiles: ["src/apply-migrations.ts"],
    // workerd can't read Vitest's module cache on the host's disk.
    fsModuleCache: false,
  },
});

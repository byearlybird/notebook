import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig, lazyPlugins } from "vite-plus";

const path = (relative: string) => new URL(relative, import.meta.url).pathname;

export default defineConfig({
  plugins: lazyPlugins(() => [
    cloudflareTest(async () => ({
      wrangler: { configPath: path("wrangler.test.jsonc") },
      miniflare: { bindings: { ACCOUNTS_MIGRATIONS: await readD1Migrations(path("migrations")) } },
    })),
  ]),
  test: {
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/apply-migrations.ts"],
    // workerd can't read Vitest's module cache on the host's disk.
    fsModuleCache: false,
  },
});

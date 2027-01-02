import tailwind from "bun-plugin-tailwind";
import { cp, rm } from "node:fs/promises";
import { bundleWorkers } from "@byearlybird/starling-client/bundle-workers";
import { WORKER_ENTRYPOINTS } from "./worker-entrypoints";

// The apps carry their own build, as they reach the live server from a page of their own
const DIST = `${import.meta.dir}/${process.argv.includes("--app") ? "dist-app" : "dist"}`;

await rm(DIST, { recursive: true, force: true });
await cp(`${import.meta.dir}/public`, DIST, { recursive: true });

await Bun.build({
  entrypoints: [`${import.meta.dir}/index.html`],
  outdir: DIST,
  // server/serve-page.ts has browsers keep everything in assets/ for good, so each name holds a hash
  naming: { chunk: "assets/[name]-[hash].[ext]", asset: "assets/[name]-[hash].[ext]" },
  publicPath: "/",
  plugins: [tailwind],
  define: {
    // Set by Tauri, to "darwin" or "ios"
    "process.env.TAURI_ENV_PLATFORM": JSON.stringify(process.env.TAURI_ENV_PLATFORM ?? ""),
  },
  // Bun would inline the fonts in the stylesheet, and the CSP in server/serve-page.ts refuses that
  loader: { ".woff2": "copy" },
  minify: true,
});

await bundleWorkers({
  entrypoints: WORKER_ENTRYPOINTS,
  isDevelopment: false,
  outdir: `${DIST}/workers`,
});

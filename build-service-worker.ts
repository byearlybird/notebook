import { generateSW } from "workbox-build";

const DIST = `${import.meta.dirname}/dist`;

/** Runs after the page's build, as the service worker lists every file in `dist` to keep offline. */
const { count, size, warnings } = await generateSW({
  globDirectory: DIST,
  globPatterns: ["**/*.{js,css,html,png,woff2,wasm,webmanifest}"],
  // Installed copies update from this URL, so it can't change
  swDest: `${DIST}/sw.js`,
  // The names of these files already hold a hash
  dontCacheBustURLsMatching: /^assets\//,
  cleanupOutdatedCaches: true,
  navigateFallback: "/index.html",
  // The server answers these, so the service worker never serves the page there
  navigateFallbackDenylist: [/^\/api\//, /^\/starling\//],
  sourcemap: false,
});

// Workbox only warns when it leaves out a file, such as one over 2 MiB, which would break the app offline
if (warnings.length > 0) throw new Error(warnings.join("\n"));

console.log(`dist/sw.js keeps ${count} files (${Math.round(size / 1024)} KiB) offline`);

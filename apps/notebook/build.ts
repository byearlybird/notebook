import tailwind from "bun-plugin-tailwind";
import { cp, rm } from "node:fs/promises";
import { bundleWorkers } from "./bundle-workers";
import { STARLING_URL } from "./src/starling-url";

const DIST = `${import.meta.dir}/dist`;

await rm(DIST, { recursive: true, force: true });
await cp(`${import.meta.dir}/public`, DIST, { recursive: true });

const headers = await Bun.file(`${DIST}/_headers`).text();
const connectSrc = "connect-src 'self' STARLING_URL;";
if (!headers.includes(connectSrc)) throw new Error(`public/_headers has no "${connectSrc}"`);
await Bun.write(
  `${DIST}/_headers`,
  headers.replace(connectSrc, `connect-src 'self' ${STARLING_URL};`),
);

await Bun.build({
  entrypoints: [`${import.meta.dir}/index.html`],
  outdir: DIST,
  // public/_headers has browsers keep everything in assets/ for good, so each name holds a hash
  naming: { chunk: "assets/[name]-[hash].[ext]", asset: "assets/[name]-[hash].[ext]" },
  publicPath: "/",
  plugins: [tailwind],
  // Bun would inline the fonts in the stylesheet, and the CSP in public/_headers refuses that
  loader: { ".woff2": "copy" },
  minify: true,
});

await bundleWorkers({ development: false, outdir: `${DIST}/workers` });

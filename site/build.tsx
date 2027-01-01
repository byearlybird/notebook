import tailwind from "bun-plugin-tailwind";
import { rm } from "node:fs/promises";
import { basename } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { PRIVACY_PATH } from "./document";
import type { Assets } from "./document";
import { LandingPage } from "./page";
import type { Pictures } from "./page";
import { PrivacyPolicy } from "./privacy-policy";

// Served at byearlybird.com/notebook, so everything sits under that path
const BASE = "/notebook";
const ROOT = `${import.meta.dir}/..`;
const DIST = `${ROOT}/dist-site`;

await rm(DIST, { recursive: true, force: true });

const { outputs } = await Bun.build({
  entrypoints: [`${import.meta.dir}/site.css`],
  outdir: DIST + BASE,
  naming: { entry: "assets/[name]-[hash].[ext]", asset: "assets/[name]-[hash].[ext]" },
  publicPath: `${BASE}/`,
  plugins: [tailwind],
  // Bun would inline the fonts in the stylesheet
  loader: { ".woff2": "copy" },
  minify: true,
});
const builtUrls = outputs.map(({ path }) => `${BASE}/assets/${basename(path)}`);
const stylesheetUrl = builtUrls.find((url) => url.endsWith(".css"));
if (!stylesheetUrl) throw new Error("The stylesheet wasn't built");

/** Copies a file to a name that holds a hash of its content, and returns its URL. */
async function copyAsset(path: string): Promise<string> {
  const content = await Bun.file(path).bytes();
  const name = basename(path).replace(/\.\w+$/, `-${Bun.hash(content).toString(36)}$&`);
  const url = `${BASE}/assets/${name}`;
  await Bun.write(DIST + url, content);
  return url;
}

async function copyCloseUp(name: string) {
  const path = `${import.meta.dir}/images/${name}`;
  return {
    light: await copyAsset(`${path}-light.webp`),
    dark: await copyAsset(`${path}-dark.webp`),
  };
}

async function writePage(path: string, page: ReactNode): Promise<void> {
  const html = `<!doctype html>${renderToStaticMarkup(page)}`;
  await Bun.write(`${DIST}${path}/index.html`, html);
}

const assets: Assets = {
  css: stylesheetUrl,
  fonts: builtUrls.filter((url) => /\/(besley|schibsted-grotesk)-latin-wght/.test(url)),
  icon: await copyAsset(`${ROOT}/favicon.png`),
  preview: await copyAsset(`${ROOT}/docs/screenshot.png`),
};
const pictures: Pictures = {
  phone: await copyCloseUp("phone"),
  closeUps: {
    today: await copyCloseUp("today"),
    review: await copyCloseUp("review"),
    search: await copyCloseUp("search"),
    habits: await copyCloseUp("habits"),
  },
};
await writePage(BASE, <LandingPage assets={assets} pictures={pictures} />);
await writePage(PRIVACY_PATH, <PrivacyPolicy assets={assets} />);
// Nothing else is on the domain. Temporary, as browsers would remember a permanent one
await Bun.write(`${DIST}/_redirects`, `/ ${BASE} 302\n`);

import tailwind from "bun-plugin-tailwind";
import { rm } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { LandingPage } from "./page";

// Served at byearlybird.com/notebook, so everything sits under that path
const BASE = "/notebook";
const ROOT = `${import.meta.dir}/..`;
const DIST = `${ROOT}/dist-site`;

await rm(DIST, { recursive: true, force: true });

/** Writes a file with a hash of its content in its name, and returns its URL. */
async function writeAsset(name: string, content: string | Uint8Array): Promise<string> {
  const url = `${BASE}/assets/${name.replace(/\.\w+$/, `-${Bun.hash(content).toString(36)}$&`)}`;
  await Bun.write(DIST + url, content);
  return url;
}

async function copyAsset(path: string): Promise<string> {
  return writeAsset(basename(path), await Bun.file(path).bytes());
}

const preloadedFonts: string[] = [];
const styles = await Bun.build({
  entrypoints: [`${import.meta.dir}/site.css`],
  minify: true,
  plugins: [
    tailwind,
    {
      // Bun would inline the fonts in the stylesheet
      name: "fonts",
      setup(build) {
        build.onResolve({ filter: /\.woff2$/ }, async ({ path, importer }) => {
          const url = await copyAsset(resolve(dirname(importer), path));
          if (/^(besley|schibsted-grotesk)-latin-wght/.test(basename(path))) {
            preloadedFonts.push(url);
          }
          return { path: url, external: true };
        });
      },
    },
  ],
});
const [stylesheet] = styles.outputs;
if (!stylesheet) throw new Error("The stylesheet wasn't built");

async function copyCloseUp(name: string) {
  const path = `${import.meta.dir}/images/${name}`;
  return {
    light: await copyAsset(`${path}-light.webp`),
    dark: await copyAsset(`${path}-dark.webp`),
  };
}

const page = (
  <LandingPage
    assets={{
      css: await writeAsset("site.css", await stylesheet.text()),
      fonts: preloadedFonts.toSorted(),
      icon: await copyAsset(`${ROOT}/favicon.png`),
      preview: await copyAsset(`${ROOT}/docs/screenshot.png`),
      phone: await copyCloseUp("phone"),
      closeUps: {
        today: await copyCloseUp("today"),
        review: await copyCloseUp("review"),
        search: await copyCloseUp("search"),
        habits: await copyCloseUp("habits"),
      },
    }}
  />
);
// Nothing else is on the domain. Temporary, as browsers would remember a permanent one
await Bun.write(`${DIST}/_redirects`, `/ ${BASE} 302\n`);
await Bun.write(`${DIST}${BASE}/index.html`, `<!doctype html>${renderToStaticMarkup(page)}`);

import tailwindcss from "@tailwindcss/vite";
import { createElement } from "react";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { LandingPage } from "./page";
import { PrivacyPolicy } from "./privacy-policy";

/** By the HTML file Vite builds each from, which also sets its URL. */
const PAGES: Record<string, ComponentType> = {
  "/notebook/index.html": LandingPage,
  "/notebook/privacy/index.html": PrivacyPolicy,
};

export default defineConfig({
  plugins: [tailwindcss(), renderPages(), preloadFonts()],
  build: {
    outDir: "../dist-site",
    emptyOutDir: true,
    // Everything sits under byearlybird.com/notebook
    assetsDir: "notebook/assets",
    // Keeps the favicon a file, as Safari may not show an inlined one
    assetsInlineLimit: 0,
    // The oldest with `light-dark()`: what Vite swaps in for older ones ignores `scheme-light`
    cssTarget: ["chrome123", "firefox120", "safari17.5"],
    rolldownOptions: { input: Object.keys(PAGES) },
  },
});

/** Renders to plain HTML, so the pages ship no JavaScript. */
function renderPages(): Plugin {
  return {
    name: "render-pages",
    transformIndexHtml: {
      // Before Vite looks for the files a page links to
      order: "pre",
      handler(_html, { path }) {
        const Page = PAGES[path];
        if (!Page) throw new Error(`No page for ${path}`);
        return `<!doctype html>${renderToStaticMarkup(createElement(Page))}`;
      },
    },
  };
}

function preloadFonts(): Plugin {
  return {
    name: "preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle = {} }) {
        const fonts = Object.keys(bundle).filter((file) => file.includes("-latin-wght-"));
        if (fonts.length === 0) throw new Error("No fonts to preload. Were their files renamed?");
        return fonts.map((file) => ({
          tag: "link",
          attrs: {
            rel: "preload",
            href: `/${file}`,
            as: "font",
            type: "font/woff2",
            crossorigin: "",
          },
          injectTo: "head",
        }));
      },
    },
  };
}

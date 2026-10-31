import { expect, test } from "vite-plus/test";
import { jsonLdBlocks, parseImportRequest } from "../src/import";

test("an import request is a web page's absolute URL", () => {
  const parsed = parseImportRequest({
    url: " https://cookieandkate.com/best-lentil-soup-recipe/ ",
  });
  expect(parsed.ok && parsed.value.href).toBe("https://cookieandkate.com/best-lentil-soup-recipe/");
});

test("anything else is refused", () => {
  for (const body of [
    null,
    "https://example.com",
    {},
    { url: 42 },
    { url: "not a url" },
    { url: "/recipes/1" },
    { url: "file:///etc/passwd" },
    { url: "javascript:alert(1)" },
    { url: `https://example.com/${"a".repeat(2048)}` },
  ]) {
    expect(parseImportRequest(body).ok).toBe(false);
  }
});

// The shape a WordPress recipe site serves: an @graph block from an SEO plugin
// that holds the Recipe, beside an unrelated block, a broken one and a script.
const page = `<!doctype html>
<html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Some Blog"}</script>
<script TYPE='application/ld+json' class="yoast-schema-graph">
{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Recipe","name":"Tomato pasta"}]}
</script>
<script type="application/ld+json">{ not json, a CMS bug }</script>
<script type="text/javascript">var recipe = {"@type": "Recipe"};</script>
</head><body><h1>Tomato pasta</h1></body></html>`;

test("a page's JSON-LD blocks are collected in order, skipping broken ones and other scripts", () => {
  expect(jsonLdBlocks(page)).toEqual([
    { "@context": "https://schema.org", "@type": "Organization", name: "Some Blog" },
    {
      "@context": "https://schema.org",
      "@graph": [{ "@type": "WebPage" }, { "@type": "Recipe", name: "Tomato pasta" }],
    },
  ]);
});

test("a page without JSON-LD has no blocks", () => {
  expect(jsonLdBlocks("<html><body><p>Just a blog post.</p></body></html>")).toEqual([]);
});

test("a page of unclosed JSON-LD tags is read in linear time", () => {
  // A lazy match to "</script>" rescanned the rest of the page from every unclosed tag:
  // at this size, a minute of CPU rather than milliseconds.
  const page = '<script type="application/ld+json">'.repeat(30_000);
  expect(jsonLdBlocks(page)).toEqual([]);
});

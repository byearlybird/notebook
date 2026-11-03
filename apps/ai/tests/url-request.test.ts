import { expect, test } from "vite-plus/test";
import { parseUrlRequest } from "../src/url-request";

test("a url request is an absolute web URL, trimmed", () => {
  const parsed = parseUrlRequest({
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
    expect(parseUrlRequest(body).ok).toBe(false);
  }
});

import { expect, test } from "vite-plus/test";
import { allowedOrigin } from "../src/origin.ts";

test("allowedOrigin admits the apps, notebook previews, and the dev server", () => {
  for (const origin of [
    "https://notebook.byearlybird.com",
    "https://byearlybird.com",
    "https://pr-12-earlybird-notebook.rsvzgk29j8.workers.dev",
    "http://localhost:1420",
  ]) {
    expect(allowedOrigin(origin)).toBe(origin);
  }
});

test("allowedOrigin refuses everything else", () => {
  for (const origin of [
    null,
    "",
    "null",
    "http://notebook.byearlybird.com",
    "https://notebook.byearlybird.com:8443",
    "https://notbyearlybird.com",
    "https://byearlybird.com.example.net",
    "https://someone-else.workers.dev",
    "https://pr-12-earlybird-meals.rsvzgk29j8.workers.dev",
    "https://pr-12-earlybird-notebook.someone-else.workers.dev",
    "http://localhost:8787",
  ]) {
    expect(allowedOrigin(origin)).toBeNull();
  }
});

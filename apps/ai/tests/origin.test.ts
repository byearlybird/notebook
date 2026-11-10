import { expect, test } from "vite-plus/test";
import { allowedOrigin } from "../src/origin";

test("allowedOrigin admits the apps, their previews, and their dev servers", () => {
  for (const origin of [
    "https://notebook.byearlybird.com",
    "https://byearlybird.com",
    "https://meals.byearlybird.com",
    "https://pr-12-earlybird-notebook.rsvzgk29j8.workers.dev",
    "https://pr-12-earlybird-meals.rsvzgk29j8.workers.dev",
    "https://pr-12-earlybird-plates.rsvzgk29j8.workers.dev",
    "http://localhost:1420",
    "http://localhost:1423",
    "http://localhost:1425",
    "http://localhost:1426",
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
    "https://pr-12-earlybird-workouts.rsvzgk29j8.workers.dev",
    "https://pr-12-earlybird-notebook.someone-else.workers.dev",
    "http://localhost:8787",
  ]) {
    expect(allowedOrigin(origin)).toBeNull();
  }
});

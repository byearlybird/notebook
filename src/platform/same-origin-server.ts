import type { Platform } from "./platform";

export const sameOriginServer: Platform["server"] = {
  url: new URL("/api/", window.location.origin).href,
  // Wrapped, as the browser's own refuses to run as another object's method.
  fetch: ((input, init) => fetch(input, init)) satisfies typeof fetch,
};

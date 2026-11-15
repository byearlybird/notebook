/** Where a page that may call the Worker comes from: the notebook's and Plates' dev servers, and Tauri's bundled page on macOS and iOS. */
const ALLOWED_ORIGINS = new Set([
  "http://localhost:1420",
  "http://localhost:1426",
  "tauri://localhost",
]);

/**
 * Whether a page may call the Worker from `origin`: the Tauri apps and their
 * dev servers. This stops other sites' pages, since a browser always says
 * where a request came from; anything that isn't a browser can send what it
 * likes.
 */
export function allowedOrigin(origin: string | null): string | null {
  return origin !== null && ALLOWED_ORIGINS.has(origin) ? origin : null;
}

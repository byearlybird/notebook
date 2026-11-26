/** Where a page that may call the Worker comes from: the notebook's and Plates' dev servers, Tauri's bundled page on macOS and iOS, and the notebook on the web. */
const ALLOWED_ORIGINS = new Set([
  "http://localhost:1420",
  "http://localhost:1426",
  "tauri://localhost",
  "https://notebook.byearlybird.com",
]);

/**
 * Whether a page may call the Worker from `origin`: the Tauri apps, their dev
 * servers and the notebook on the web. This stops other sites' pages, since a browser always says
 * where a request came from; anything that isn't a browser can send what it
 * likes.
 */
export function allowedOrigin(origin: string | null): string | null {
  return origin !== null && ALLOWED_ORIGINS.has(origin) ? origin : null;
}

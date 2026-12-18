const ALLOWED_ORIGINS = new Set([
  "http://localhost:1420",
  "http://localhost:1426",
  "https://notebook.byearlybird.com",
  "https://plates.byearlybird.com",
]);

/**
 * This only stops other sites' pages: anything that isn't a browser can send the origin it likes.
 */
export function allowedOrigin(origin: string | null): string | null {
  return origin !== null && ALLOWED_ORIGINS.has(origin) ? origin : null;
}

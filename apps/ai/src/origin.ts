/** The notebook's, Meals', Budget's and Plates' dev servers. */
const DEV_ORIGINS = new Set([
  "http://localhost:1420",
  "http://localhost:1423",
  "http://localhost:1425",
  "http://localhost:1426",
]);

/**
 * Whether a page may call the Worker from `origin`: the apps on byearlybird.com,
 * the notebook's, Meals' and Plates' per-PR Workers Previews, and their dev servers. This
 * stops other sites' pages, since a browser always says where a request came
 * from; anything that isn't a browser can send what it likes.
 */
export function allowedOrigin(origin: string | null): string | null {
  if (origin === null) return null;
  if (DEV_ORIGINS.has(origin)) return origin;
  let host: string;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.port !== "") return null;
    host = url.hostname;
  } catch {
    return null;
  }
  if (host === "byearlybird.com" || host.endsWith(".byearlybird.com")) return origin;
  // `wrangler preview --name pr-N` serves a Preview at pr-N-earlybird-<app>.<account
  // subdomain>.workers.dev. Pinned to this account's, since any account can name a Worker the same.
  if (/^[a-z0-9-]+-earlybird-(notebook|meals|plates)\.rsvzgk29j8\.workers\.dev$/.test(host))
    return origin;
  return null;
}

import { getJSON, postJSON } from "./http";
import type { Fetch } from "./http";
import type { SyncTransport } from "./sync-client";

/** A URL that names a directory, so that route names resolve below it. */
function directory(url: string | URL): URL {
  const base = new URL(url);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return base;
}

/**
 * The relay below the server's routes at `url`, an absolute URL, which `createServer` serves.
 * Requests go through `fetch`, the app shell's, which keeps the session cookie. Calls reject with
 * a RelayError when the relay refuses them, and with the network's error when it cannot be reached.
 */
export function httpRelay({ url, fetch }: { url: string | URL; fetch: Fetch }): SyncTransport {
  const base = new URL("sync/", directory(url));
  return {
    push: (body, signal) => postJSON(fetch, new URL("push", base), body, { signal }),
    pull: ({ spaceID, deviceID, after, limit }, signal) => {
      const target = new URL("pull", base);
      target.search = new URLSearchParams({
        space: spaceID,
        device: deviceID,
        after: String(after),
        limit: String(limit),
      }).toString();
      return getJSON(fetch, target, { signal });
    },
  };
}

import { getJSON, postJSON, relayBase } from "./http";
import { parseFeedMessage } from "@byearlybird/starling-protocol/sync";
import type { SyncTransport } from "./sync-client";
import { parseJSON } from "./sync";

/**
 * The server spaces sync through. Calls reject with a RelayError when the
 * relay refuses them, and with the network's error when it cannot be reached.
 */
export type Relay = SyncTransport;

type HttpRelayOptions = {
  /** Where the relay's routes are, such as `relayBase(basePath)`; relative URLs resolve against the page. Defaults to `relayBase()`, /relay/ on the page's origin. */
  url?: string | URL;
};

/**
 * The relay's routes, which the server's `createServer` serves. Requests carry the
 * page's cookies, so the server can read the session.
 */
export function httpRelay({ url: relayURL }: HttpRelayOptions = {}): Relay {
  const base =
    relayURL === undefined ? relayBase() : new URL(relayURL, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return httpTransport({ url: new URL("sync/", base) });
}

/** How long a closed change feed waits before reconnecting. */
const RECONNECT_DELAY_MS = 5_000;

type HttpTransportOptions = {
  /** Where the relay's sync routes are, such as `sync/` below `relayBase()`. */
  url: string | URL;
};

/**
 * The relay's routes, which the server's `createServer` serves, and their WebSocket
 * change feed. Requests carry the page's cookies, so the app's access check can
 * read its session.
 */
export function httpTransport({ url: syncURL }: HttpTransportOptions): SyncTransport {
  const base = new URL(syncURL, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const url = (path: string, params?: Record<string, string>) => routeURL(base, path, params);
  const post = (path: string, body: object, signal: AbortSignal) =>
    postJSON(url(path), body, { signal });
  return {
    push: (request, signal) => post("push", request, signal),
    pull: ({ spaceID, deviceID, after, limit }, signal) =>
      getJSON(
        url("pull", {
          space: spaceID,
          device: deviceID,
          after: String(after),
          limit: String(limit),
        }),
        { signal },
      ),
    events(spaceID, onMessage, onConnection) {
      let socket: WebSocket | undefined;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;
      const connect = () => {
        const feed = url("events", { space: spaceID });
        feed.protocol = feed.protocol === "https:" ? "wss:" : "ws:";
        socket = new WebSocket(feed);
        socket.onopen = () => onConnection(true);
        socket.onmessage = ({ data }) => {
          const message = parseFeedMessage(parseJSON(typeof data === "string" ? data : undefined));
          if (message.ok) onMessage(message.value);
          else console.warn("Ignored an unknown change feed message", data);
        };
        socket.onclose = () => {
          onConnection(false);
          if (!stopped) retry = setTimeout(connect, RECONNECT_DELAY_MS);
        };
      };
      connect();
      return () => {
        stopped = true;
        clearTimeout(retry);
        socket?.close();
      };
    },
  };
}

function routeURL(base: URL, path: string, params: Record<string, string> = {}): URL {
  const target = new URL(path, base);
  target.search = new URLSearchParams(params).toString();
  return target;
}

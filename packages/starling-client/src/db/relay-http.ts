import { getJSON, postJSON, RelayError, refusal, relayBase, send } from "./http";
import {
  parseBlobPage,
  parseReservationResponse,
  parseUploadedPart,
} from "@byearlybird/starling-protocol/files";
import { orThrow } from "@studio/utils";
import { parseFeedMessage } from "@byearlybird/starling-protocol/sync";
import type { SyncTransport } from "./sync-client";
import { parseJSON } from "./sync";
import type { FileTransport } from "./files";

/**
 * The server spaces sync through, and where their files go; without `files`,
 * files stay on this device. Calls reject with a RelayError when the relay
 * refuses them, and with the network's error when it cannot be reached.
 */
export type Relay = SyncTransport & { files?: FileTransport };

type HttpRelayOptions = {
  /** Where the relay's routes are, such as `relayBase(basePath)`; relative URLs resolve against the page. Defaults to `relayBase()`, /relay/ on the page's origin. */
  url?: string | URL;
  /** Whether files sync through the relay, which needs the server's `createServer` to be given `files`; otherwise they stay on this device. Off by default. */
  syncFiles?: boolean;
};

/**
 * The relay's routes, which the server's `createServer` serves. Requests carry the
 * page's cookies, so the server can read the session.
 */
export function httpRelay({ url: relayURL, syncFiles = false }: HttpRelayOptions = {}): Relay {
  const base =
    relayURL === undefined ? relayBase() : new URL(relayURL, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const transport = httpTransport({ url: new URL("sync/", base) });
  // A server without `files` refuses every file route, so a relay that has none is never asked.
  if (!syncFiles) return transport;
  return { ...transport, files: httpFiles(base) };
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
    pull: ({ spaceID, deviceID, after, segment, limit }, signal) =>
      getJSON(
        url("pull", {
          space: spaceID,
          device: deviceID,
          after: String(after),
          limit: String(limit),
          ...(segment && { segmentEnd: String(segment.end), applied: String(segment.applied) }),
        }),
        { signal },
      ),
    compact: {
      plan: (request, signal) => post("compact/plan", request, signal),
      readLog: ({ spaceID, after, end, limit }, signal) =>
        getJSON(
          url("compact/log", {
            space: spaceID,
            after: String(after),
            end: String(end),
            limit: String(limit),
          }),
          { signal },
        ),
      readSegment: ({ spaceID, start, end, part }, signal) =>
        getJSON(
          url("compact/segment", {
            space: spaceID,
            start: String(start),
            end: String(end),
            part: String(part),
          }),
          { signal },
        ),
      upload: (request, signal) => post("compact/upload", request, signal),
      commit: (request, signal) => post("compact/commit", request, signal),
    },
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

/** The relay has no such upload any more: it expired, was aborted, or completed from another device. */
const isGone = (error: unknown) =>
  error instanceof RelayError && (error.status === 404 || error.status === 409);

/** The blob routes the server serves when it has a bucket, with the statuses it refuses with mapped to the transport's outcomes. */
function httpFiles(base: URL): FileTransport {
  const url = (path: string, params: Record<string, string>) => routeURL(base, path, params);
  return {
    async reserve({ spaceID, blobID, size, multipart }, signal) {
      let response: Record<string, unknown>;
      try {
        response = await postJSON(
          url(`blobs/${blobID}`, { space: spaceID }),
          { size, multipart },
          { signal },
        );
      } catch (error) {
        // 413: this file alone is too large, or the space's files together are over its quota.
        if (error instanceof RelayError && error.status === 413)
          return { kind: "refused", reason: error.message };
        throw error;
      }
      return orThrow(parseReservationResponse(response), "Invalid relay response");
    },
    async upload({ spaceID, blobID, body }, signal) {
      await send(url(`blobs/${blobID}`, { space: spaceID }), { method: "PUT", body, signal });
    },
    async uploadPart({ spaceID, blobID, uploadID, partNumber, body }, signal) {
      let response: Record<string, unknown>;
      try {
        response = await send(
          url(`blobs/${blobID}/parts/${partNumber}`, { space: spaceID, upload: uploadID }),
          { method: "PUT", body, signal },
        );
      } catch (error) {
        if (isGone(error)) return { kind: "gone" };
        throw error;
      }
      return {
        kind: "uploaded",
        part: orThrow(parseUploadedPart(response), "Invalid relay response"),
      };
    },
    async complete({ spaceID, blobID, uploadID, parts }, signal) {
      try {
        await postJSON(
          url(`blobs/${blobID}/complete`, { space: spaceID, upload: uploadID }),
          { parts },
          { signal },
        );
      } catch (error) {
        if (isGone(error)) return { kind: "gone" };
        throw error;
      }
      return { kind: "completed" };
    },
    async download({ spaceID, blobID, range }, signal) {
      const headers: HeadersInit = range
        ? { range: `bytes=${range.offset}-${range.offset + range.length - 1}` }
        : {};
      const response = await fetch(url(`blobs/${blobID}`, { space: spaceID }), { headers, signal });
      if (response.status === 404) return null;
      if (!response.ok) return refusal(response);
      // A relay that ignored the range would send bytes from the wrong place.
      if (
        range &&
        (response.status !== 206 ||
          !response.headers.get("content-range")?.startsWith(`bytes ${range.offset}-`))
      ) {
        await response.body?.cancel();
        throw new TypeError("The relay did not send the range asked for");
      }
      if (!response.body) throw new TypeError("Invalid relay response");
      return response.body;
    },
    async exists({ spaceID, blobID }, signal) {
      const response = await fetch(url(`blobs/${blobID}`, { space: spaceID }), {
        method: "HEAD",
        cache: "no-store",
        signal,
      });
      if (response.status === 404) return false;
      if (!response.ok)
        throw new RelayError(response.status, `Relay request failed: ${response.status}`);
      return true;
    },
    async remove({ spaceID, blobID }, signal) {
      await send(url(`blobs/${blobID}`, { space: spaceID }), { method: "DELETE", signal });
    },
    async list({ spaceID, after }, signal) {
      return orThrow(
        parseBlobPage(
          await getJSON(
            url("blobs", after === null ? { space: spaceID } : { space: spaceID, after }),
            { signal },
          ),
        ),
        "Invalid relay response",
      );
    },
  };
}

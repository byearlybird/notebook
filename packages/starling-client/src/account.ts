import type { DatabaseID } from "@byearlybird/starling-protocol/ids";
import { ROUTES, syncQuery } from "@byearlybird/starling-protocol/routes";
import type { OpenOptions } from "@starlingdb/worker";
import { accountData, dataFile } from "./account-data";
import type { AppData, DataHandle, DataTarget } from "./account-data";
import type { StorageNames } from "./device";
import type { Fetch } from "./http";
import { openSession } from "./session";
import type { OpenedSession } from "./session";
import { httpSignIn } from "./sign-in";
import type { SignInActions } from "./sign-in";

// What joins an account's session to the app's StarlingDB files: which file a device shows, when
// it syncs and with what, and when it leaves the device
// (docs/adr/0012-starling-opens-the-apps-starlingdb-files.md).

export type ConnectOptions = {
  /**
   * Prefixes what the app keeps on the device besides its records: `<name>:keys`, `<name>:session`,
   * `<name>:space` and `<name>:device`.
   */
  name: string;
  /** Where the server's routes are, and the app's `fetch` to reach them. */
  server: { url: string | URL; fetch: Fetch };
  /** Keeps names an app used before. */
  names?: Partial<StorageNames>;
};

export type SyncedFile = {
  /** Names the file on the device. An account's file adds its space, so each has its own. */
  file: string;
  /** Which of the space's databases the file syncs with. */
  database: DatabaseID;
  /**
   * A file syncs when it opens and after each write here. To hear of other devices' writes it
   * polls, as the server has no socket for a change feed, or, `"on-demand"`, syncs only when the app
   * calls `sync()`.
   */
  syncs?: "polling" | "on-demand";
};

export type OpenedAccount = Omit<OpenedSession, "close" | "signedInAs"> & {
  readonly signIn: SignInActions;
  /**
   * Which files the app shows. Undefined while the session has yet to say whether an account's
   * files sync, since a file opened without sync would not sync until the page loaded again.
   */
  readonly target: DataTarget | undefined;
};

export type Connection = {
  /** StarlingDB's `device`: stamps this device's writes, so it stays the same. The server sees it. */
  readonly device: string;
  /**
   * StarlingDB's `fetch`. Sync requests go from the worker to the page, which is where a refused
   * session is heard of.
   */
  readonly fetch: Fetch;
  /** How StarlingDB opens one of the app's files for `target`, for an opener to return. */
  openOptions: (target: DataTarget, file: SyncedFile) => OpenOptions;
  /**
   * Opens the account's session over the app's data, once per page. Its `subscribe` also tells of
   * a new `target`.
   */
  openAccount: <Db extends DataHandle>(data: AppData<Db>) => OpenedAccount;
};

const POLL_MS = 5_000;

function deviceName(storage: Storage, key: string): string {
  const saved = storage.getItem(key);
  if (saved) return saved;
  const device = crypto.randomUUID();
  storage.setItem(key, device);
  return device;
}

/** A sync answered 401 is how a device that stays open learns its session ended. */
export function hearRefusedSyncs(fetch: Fetch): {
  fetch: Fetch;
  onSessionRefused: (listener: (error: unknown) => void) => () => void;
} {
  const refused = new Set<(error: unknown) => void>();
  return {
    async fetch(input, init) {
      const response = await fetch(input, init);
      if (response.status === 401) {
        const error = new Error("The server refused the sync: the session ended");
        for (const listener of Array.from(refused)) listener(error);
      }
      return response;
    },
    onSessionRefused(listener) {
      refused.add(listener);
      return () => void refused.delete(listener);
    },
  };
}

/**
 * The app's side of its Starling server. StarlingDB's client takes `device`, `fetch` and
 * `openOptions`, and `openAccount` takes the databases that client opens, so make the client
 * between the two.
 */
export function connect({ name, server, names }: ConnectOptions): Connection {
  const syncs = hearRefusedSyncs(server.fetch);
  return {
    device: deviceName(localStorage, `${name}:device`),
    fetch: syncs.fetch,
    openOptions(target, { file, database, syncs: when = "polling" }) {
      const opened = { file: dataFile(file, target) };
      if (target.kind !== "account-syncing") return opened;
      const query = syncQuery({ spaceID: target.spaceID, database });
      const url = new URL(`${ROUTES.sync}?${query}`, server.url).href;
      return {
        ...opened,
        secret: target.secret,
        sync: when === "polling" ? { url, pollMs: POLL_MS } : { url },
      };
    },
    openAccount(appData) {
      const data = accountData({
        ...appData,
        name,
        storage: localStorage,
        reload: () => window.location.reload(),
        onSessionRefused: syncs.onSessionRefused,
      });
      const session = openSession({ name, data: data.session, names, server });
      // Once the session knows who the device works as, it has started sync if it is going to.
      function settleOnceStarted() {
        if (session.session.kind !== "starting") data.settle();
      }
      session.subscribe(settleOnceStarted);
      settleOnceStarted();
      return {
        get session() {
          return session.session;
        },
        get target() {
          return data.target;
        },
        subscribe(listener) {
          const unsubscribes = [session.subscribe(listener), data.subscribe(listener)];
          return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
        },
        signIn: httpSignIn(new URL(server.url), server.fetch, session.signedInAs),
        actions: session.actions,
        encryption: session.encryption,
      };
    },
  };
}

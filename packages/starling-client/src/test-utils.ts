// Fakes of the server and fixtures for tests of sessions, here and in apps and packages built on this one.
// Not published: `@byearlybird/starling-client/testing` is the public part.
import "fake-indexeddb/auto";
import { vi } from "vite-plus/test";
import { collection, s } from "./db/database";
import { createAccountKey } from "./db/encryption";
import type { KeyBundle } from "./db/encryption";
import type { BlobStoreDescriptor } from "./db/files";
import type { Relay } from "./db/relay-http";
import { openSpace } from "./db/space";
import type { StorageAdapter, StorageDescriptor } from "./db/storage";
import { createMemoryStorage } from "./db/storage-memory";
import { memoryBlobs } from "./db/blobs-memory";
import type { FeedMessage } from "@byearlybird/starling-protocol/sync";
import { spaceID } from "@byearlybird/starling-protocol/test-utils";
import type { User } from "@byearlybird/starling-protocol/account";
import type { KeyID } from "@byearlybird/starling-protocol/ids";
import { memorySessionCache } from "./accounts";
import type { AccountClient, SessionCache } from "./accounts";
import type { Device } from "./device";
import type { Checked, Encryption } from "./encryption";
import { KeyConflictError, memoryDeviceKeys } from "./keys";
import type { DeviceKeys, KeyClient } from "./keys";
import { openClient } from "./client";
import type { Session, Client } from "./client";
import { passphraseEncryption } from "./passphrase";
import type { PassphraseEncryption, PassphraseState } from "./passphrase";

// The database's own parts that apps' tests reach for beyond the published `testing` entry.
export { unlockAccountKey } from "./db/encryption";
export { createMemoryStorage } from "./db/storage-memory";
export { createMemoryBlobs } from "./db/blobs-memory";
export type { StorageAdapter, StorageReader } from "./db/storage";

export type Note = { id: string; body: string };
export const collections = {
  notes: collection({ schema: s.object({ id: s.string(), body: s.string() }), key: "id" }),
};
export type TestClient = Client<typeof collections, PassphraseEncryption>;

export const ada: User = {
  userID: "user-ada",
  email: "ada@example.com",
  spaceID: spaceID("space-ada"),
};
export const grace: User = {
  userID: "user-grace",
  email: "grace@example.com",
  spaceID: spaceID("space-grace"),
};
const initialSpaceIDs = { [ada.userID]: ada.spaceID, [grace.userID]: grace.spaceID };
/** Each account's space, which a new key replaces; `resetSpaces` restores them before each test. */
const spaceIDs: Record<string, string> = { ...initialSpaceIDs };
/** `account` as the server answers for it now, in its current space. */
const withSpace = (account: User): User => ({
  ...account,
  spaceID: spaceID(spaceIDs[account.userID]!),
});
export const resetSpaces = () => {
  Object.assign(spaceIDs, initialSpaceIDs);
};
export const passphrases: Record<string, string> = {
  [ada.userID]: "ada's long passphrase",
  [grace.userID]: "grace's long passphrase",
};
// Few iterations, so unlocking in tests is quick; keys the session makes itself use the real count.
export const accountKeys = Object.fromEntries(
  await Promise.all(
    [ada, grace].map(
      async ({ userID }) =>
        [
          userID,
          await createAccountKey(passphrases[userID]!, userID, { iterations: 1000 }),
        ] as const,
    ),
  ),
);
/** A device that unlocked `account`'s key. */
export const unlockedFor = (account: User) =>
  memoryDeviceKeys({ userID: account.userID, key: accountKeys[account.userID]!.key });

/** The server's key bundles, by user, for whoever `who` says is signed in; `undefined` stands for an unreachable server. */
export function fakeKeys(
  who: () => User | null | undefined,
  bundles: Record<string, KeyBundle> = Object.fromEntries(
    Object.entries(accountKeys).map(([userID, { bundle }]) => [userID, bundle]),
  ),
) {
  const signedIn = () => {
    const account = who();
    if (account === undefined) throw new TypeError("Failed to fetch");
    if (account === null) throw new Error("Sign in to read your key");
    return account;
  };
  const client = {
    read: vi.fn(async () => bundles[signedIn().userID] ?? null),
    save: vi.fn(async (bundle: KeyBundle, replaces: KeyID | null) => {
      const account = signedIn();
      const { userID } = account;
      if ((bundles[userID]?.keyID ?? null) !== replaces)
        throw new KeyConflictError("Your key changed on another device");
      // A new key moves the account to a new space.
      if (bundle.keyID !== replaces) spaceIDs[userID] = `${spaceIDs[userID]}+${bundle.keyID}`;
      bundles[userID] = bundle;
      return withSpace(account);
    }),
  } satisfies KeyClient;
  return { ...client, bundles };
}

/** A server whose session the test sets; `undefined` stands for an unreachable one. Code 123456 signs in as `account`. */
export function fakeAccounts(session: User | null | undefined, account = ada) {
  const client = {
    current: vi.fn(async () => {
      if (session === undefined) throw new Error("Offline");
      return session && withSpace(session);
    }),
    requestCode: vi.fn(async (email: string) => {
      if (email !== account.email) throw new Error("Unknown email");
    }),
    verifyCode: vi.fn(async (_email: string, code: string) => {
      if (code !== "123456") throw new Error("That code is wrong or has expired");
      session = account;
      return withSpace(account);
    }),
    signOut: vi.fn(async () => {
      session = null;
    }),
  } satisfies AccountClient;
  return { ...client, who: () => session };
}

/**
 * The relay. Its log stays empty, so pushed changes stay pending; the test
 * reads what was sent from `pushed`. `offline` fails every call as the network would.
 */
export function fakeRelay() {
  const state = {
    /** How many mutations each space was sent. */
    pushed: new Map<string, number>(),
    /** The schema epoch the relay answers pushes with. */
    epoch: 1,
    offline: false,
    feeds: new Map<string, (message: FeedMessage) => void>(),
  };
  const reach = () => {
    if (state.offline) throw new TypeError("Failed to fetch");
  };
  const relay = {
    push: vi.fn<Relay["push"]>(async ({ spaceID, mutations }) => {
      reach();
      state.pushed.set(spaceID, (state.pushed.get(spaceID) ?? 0) + mutations.length);
      return {
        lastMutationID: mutations.at(-1)!.mutationID,
        head: 0,
        appended: 0,
        epoch: state.epoch,
      };
    }),
    pull: vi.fn<Relay["pull"]>(async ({ after }) => {
      reach();
      return { from: after, cursor: after, hasMore: false, epoch: 1, entries: [] };
    }),
    events(spaceID, onMessage, onConnection) {
      state.feeds.set(spaceID, onMessage);
      onConnection(true);
      return () => {
        state.feeds.delete(spaceID);
      };
    },
  } satisfies Relay;
  return { relay, state };
}

/** A relay for spaces that never start syncing. */
export const unusedRelay: Relay = {
  push: () => Promise.reject(new Error("This test does not sync")),
  pull: () => Promise.reject(new Error("This test does not sync")),
};

/** Memory storage that reopens the same data, as IndexedDB reopens a database by name. */
export function reopenableStorage(): StorageDescriptor {
  let kept: Promise<StorageAdapter> | undefined;
  return {
    open: () =>
      (kept ??= createMemoryStorage().then((adapter) => ({ ...adapter, close: async () => {} }))),
  };
}

/** A device whose deletions only record that they were asked for. */
export function fakeDevice() {
  return {
    clearData: vi.fn(async () => {}),
    resetLocalData: vi.fn(async () => {}),
  } satisfies Device;
}

export type TestOptions = {
  accounts: ReturnType<typeof fakeAccounts>;
  /** The server's key bundles; by default every account has its test key. */
  keys?: KeyClient;
  /** This device's key; by default, Ada's. */
  deviceKeys?: DeviceKeys;
  relay: Relay;
  storage?: StorageDescriptor;
  blobs?: BlobStoreDescriptor;
  session?: SessionCache;
};

/** Opens a session on fakes; close it with `client.close()`. */
export async function openTestClient(options: TestOptions) {
  const device = fakeDevice();
  const session = options.session ?? memorySessionCache();
  const client = await openClient({
    name: "test",
    collections,
    storage: options.storage ?? reopenableStorage(),
    blobs: options.blobs ?? memoryBlobs(),
    relay: options.relay,
    accounts: options.accounts,
    session,
    device,
    encryption: passphraseEncryption({
      keys: options.keys ?? fakeKeys(options.accounts.who),
      deviceKeys: options.deviceKeys ?? unlockedFor(ada),
    }),
  });
  return { client, device, session };
}

/** Waits on the real clock until `condition` holds, long enough for deriving a key from a passphrase. */
export async function waitFor(condition: () => boolean, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Expected behavior did not complete");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Waits until the session reaches `kind`, and returns it. */
export async function waitForSession<K extends PassphraseState, Kind extends Session<K>["kind"]>(
  client: Pick<Client<typeof collections, Encryption<K, unknown>>, "session">,
  kind: Kind,
): Promise<Extract<Session<K>, { kind: Kind }>> {
  await waitFor(() => client.session.kind === kind);
  return client.session as Extract<Session<K>, { kind: Kind }>;
}

type SignedIn<K extends PassphraseState> = Extract<Session<K>, { kind: "signed-in" }>;

/** Waits until the session is signed in with its encryption in state `kind`, and returns it. */
export async function waitForEncryption<K extends PassphraseState, Kind extends Checked<K>["kind"]>(
  client: Pick<Client<typeof collections, Encryption<K, unknown>>, "session">,
  kind: Kind,
): Promise<SignedIn<K> & { encryption: Extract<K, { kind: Kind }> }> {
  await waitFor(
    () => client.session.kind === "signed-in" && client.session.encryption.kind === kind,
  );
  return client.session as SignedIn<K> & { encryption: Extract<K, { kind: Kind }> };
}

/** Waits until the session syncs: signed in, with its encryption ready. */
export const waitForSyncing = <K extends PassphraseState>(
  client: Pick<Client<typeof collections, Encryption<K, unknown>>, "session">,
) => waitForEncryption(client, "ready");

export const note: Note = { id: "note", body: "Groceries" };

/** A space in `storage` with one unsynced note, bound to the space of `syncedAs` when given. */
export async function storeNote(storage: StorageDescriptor, syncedAs?: User) {
  const space = await openSpace({
    storage,
    relay: syncedAs ? fakeRelay().relay : unusedRelay,
    collections,
    blobs: memoryBlobs(),
  });
  if (syncedAs) {
    await space.startSync(accountKeys[syncedAs.userID]!.key, syncedAs.spaceID);
    space.stopSync();
  }
  await space.insert("notes", note);
  await space.close();
}

export const pulledSpaces = (relay: {
  pull: { mock: { calls: [{ spaceID: string }, ...unknown[]][] } };
}) => new Set(relay.pull.mock.calls.map(([{ spaceID }]) => spaceID));

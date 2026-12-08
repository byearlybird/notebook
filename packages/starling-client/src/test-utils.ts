// Fakes of the server and of an app's data, and fixtures, for tests of sessions.
import { vi } from "vite-plus/test";
import { createAccountKey } from "./account-key";
import type { AccountKey, KeyBundle } from "./account-key";
import { ServerError } from "./http";
import { spaceID } from "@byearlybird/starling-protocol/test-utils";
import type { User } from "@byearlybird/starling-protocol/account";
import type { KeyID, SpaceID } from "@byearlybird/starling-protocol/ids";
import { memorySessionCache } from "./accounts";
import type { AccountClient, SessionCache } from "./accounts";
import type { Device } from "./device";
import { KeyConflictError, memoryDeviceKeys } from "./keys";
import type { DeviceKeys, KeyClient } from "./keys";
import { openSession, SpaceMismatchError } from "./session";
import type { OpenedSession, Session, SessionData } from "./session";
import type { PassphraseState } from "./passphrase";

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
    if (account === null) throw new ServerError(401, "Sign in to read your key");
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
    deleteAccount: vi.fn(async () => {
      session = null;
    }),
  } satisfies AccountClient;
  return { ...client, who: () => session };
}

/**
 * An app's data, as a session drives it. It syncs with one space once started, as a database
 * file does, and refuses any other; `boundTo` is a space it synced with before, and `pending`
 * whether it holds changes the server has not received. `refuse` is the server refusing a sync
 * because the session ended.
 */
export function fakeData(initial: { boundTo?: SpaceID; pending?: boolean } = {}) {
  const state = {
    boundTo: initial.boundTo ?? null,
    pending: initial.pending ?? false,
    /** The space it last started syncing with. */
    syncing: null as SpaceID | null,
    /** Every space it started syncing with. */
    synced: new Set<string>(),
  };
  const refused = new Set<(error: unknown) => void>();
  const data = {
    startSync: vi.fn(async (_key: AccountKey, spaceID: SpaceID) => {
      if (state.boundTo !== null && state.boundTo !== spaceID)
        throw new SpaceMismatchError(state.boundTo, spaceID);
      state.boundTo = spaceID;
      state.syncing = spaceID;
      state.synced.add(spaceID);
    }),
    hasPendingChanges: async () => state.pending,
    onSessionRefused: (listener: (error: unknown) => void) => {
      refused.add(listener);
      return () => void refused.delete(listener);
    },
    delete: async () => {},
  } satisfies SessionData;
  const refuse = () => {
    for (const listener of Array.from(refused)) listener(new ServerError(401, "Sign in to sync"));
  };
  return { data, state, refuse };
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
  /** The app's data; by default, data that never synced and holds no changes. */
  data?: SessionData;
  saved?: SessionCache;
};

/** A server no test reaches, since fakes stand in for each of its clients. */
const unreachableServer = {
  url: "https://server.test/api/",
  fetch: () => Promise.reject(new Error("This test's server is its fakes")),
};

/** Opens a session on fakes; close it with `session.close()`. */
export function openTestSession(options: TestOptions) {
  const device = fakeDevice();
  const saved = options.saved ?? memorySessionCache();
  const session = openSession({
    name: "test",
    data: options.data ?? fakeData().data,
    server: unreachableServer,
    accounts: options.accounts,
    session: saved,
    device,
    keys: options.keys ?? fakeKeys(options.accounts.who),
    deviceKeys: options.deviceKeys ?? unlockedFor(ada),
  });
  return { session, device, saved };
}

/** Waits on the real clock until `condition` holds, long enough for deriving a key from a passphrase. */
export async function waitFor(condition: () => boolean, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Expected behavior did not complete");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export async function waitForSession<Kind extends Session["kind"]>(
  opened: Pick<OpenedSession, "session">,
  kind: Kind,
): Promise<Extract<Session, { kind: Kind }>> {
  await waitFor(() => opened.session.kind === kind);
  return opened.session as Extract<Session, { kind: Kind }>;
}

type SignedIn = Extract<Session, { kind: "signed-in" }>;

/** Waits until the session is signed in with its encryption in state `kind`, and returns it. */
export async function waitForEncryption<Kind extends PassphraseState["kind"]>(
  opened: Pick<OpenedSession, "session">,
  kind: Kind,
): Promise<SignedIn & { encryption: Extract<PassphraseState, { kind: Kind }> }> {
  await waitFor(
    () => opened.session.kind === "signed-in" && opened.session.encryption.kind === kind,
  );
  return opened.session as SignedIn & { encryption: Extract<PassphraseState, { kind: Kind }> };
}

/** Waits until the session syncs: signed in, with its encryption ready. */
export const waitForSyncing = (opened: Pick<OpenedSession, "session">) =>
  waitForEncryption(opened, "ready");

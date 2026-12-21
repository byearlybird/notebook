import { vi } from "vite-plus/test";
import { createAccountKey } from "./account-key";
import type { AccountKey, KeyBundle } from "./account-key";
import type { User } from "@studio/contract";
import { createApiClient, ORPCError } from "@studio/contract/client";
import type { KeyID, SpaceID } from "@studio/contract/ids";
import type { AccountClient } from "./accounts";
import { memoryBinding } from "./binding";
import type { Binding, BindingStore } from "./binding";
import type { Device } from "./device";
import type { KeyClient } from "./keys";
import { openSession } from "./session";
import type { OpenedSession, PassphraseState, Session, SessionData } from "./session";

export const ada: User = {
  userID: "user-ada",
  email: "ada@example.com",
  spaceID: "space-ada",
};
export const grace: User = {
  userID: "user-grace",
  email: "grace@example.com",
  spaceID: "space-grace",
};
const initialSpaceIDs = { [ada.userID]: ada.spaceID, [grace.userID]: grace.spaceID };
const spaceIDs: Record<string, string> = { ...initialSpaceIDs };
const withSpace = (account: User): User => ({
  ...account,
  spaceID: spaceIDs[account.userID]!,
});
export const resetSpaces = () => {
  Object.assign(spaceIDs, initialSpaceIDs);
};
export const passphrases: Record<string, string> = {
  [ada.userID]: "ada's long passphrase",
  [grace.userID]: "grace's long passphrase",
};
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
/** A device bound to `account`, holding its key unless `key` says otherwise. */
export const boundTo = (account: User, binding: Partial<Binding> = {}): BindingStore =>
  memoryBinding({ account, key: accountKeys[account.userID]!.key, spaceID: null, ...binding });

/** `undefined` stands for an unreachable server. */
export function fakeKeys(
  who: () => User | null | undefined,
  bundles: Record<string, KeyBundle> = Object.fromEntries(
    Object.entries(accountKeys).map(([userID, { bundle }]) => [userID, bundle]),
  ),
) {
  const signedIn = () => {
    const account = who();
    if (account === undefined) throw new TypeError("Failed to fetch");
    if (account === null)
      throw new ORPCError("UNAUTHORIZED", { message: "Sign in to read your key" });
    return account;
  };
  const client = {
    read: vi.fn(async () => bundles[signedIn().userID] ?? null),
    save: vi.fn(async (bundle: KeyBundle, replaces: KeyID | null) => {
      const account = signedIn();
      const { userID } = account;
      if ((bundles[userID]?.keyID ?? null) !== replaces)
        throw new ORPCError("KEY_CONFLICT", { message: "Your key changed on another device" });
      if (bundle.keyID !== replaces) spaceIDs[userID] = `${spaceIDs[userID]}+${bundle.keyID}`;
      bundles[userID] = bundle;
      return withSpace(account);
    }),
  } satisfies KeyClient;
  return { ...client, bundles };
}

/** `undefined` stands for an unreachable server. `signIn` sets the server's session to `account`. */
export function fakeAccounts(session: User | null | undefined, account = ada) {
  const client = {
    current: vi.fn(async () => {
      if (session === undefined) throw new Error("Offline");
      return session && withSpace(session);
    }),
    signOut: vi.fn(async () => {
      session = null;
    }),
    deleteAccount: vi.fn(async () => {
      session = null;
    }),
  } satisfies AccountClient;
  const signIn = () => {
    session = account;
    return withSpace(account);
  };
  return { ...client, signIn, who: () => session };
}

/**
 * Syncs with one space once started, as a database file does, and refuses any other than the one
 * the binding names.
 */
export function fakeData(binding: BindingStore, initial: { pending?: boolean } = {}) {
  const state = {
    pending: initial.pending ?? false,
    syncing: null as SpaceID | null,
    synced: new Set<string>(),
  };
  const refused = new Set<(error: unknown) => void>();
  const data = {
    startSync: vi.fn(async (_key: AccountKey, spaceID: SpaceID) => {
      const saved = await binding.read();
      if (!saved) throw new Error("Sign in first");
      if (saved.spaceID !== null && saved.spaceID !== spaceID)
        throw new Error(`Bound to ${saved.spaceID}, not ${spaceID}`);
      await binding.update((current) => current && { ...current, spaceID });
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
    for (const listener of Array.from(refused))
      listener(new ORPCError("UNAUTHORIZED", { message: "Sign in to sync" }));
  };
  return { data, state, refuse };
}

export function fakeDevice() {
  return {
    clearData: vi.fn(async () => {}),
    resetLocalData: vi.fn(async () => {}),
  } satisfies Device;
}

export type TestOptions = {
  accounts: ReturnType<typeof fakeAccounts>;
  /** Defaults to none: a device that never signed in. */
  binding?: BindingStore;
  keys?: KeyClient;
  data?: SessionData;
};

const unreachableApi = createApiClient("https://server.test/api/", () =>
  Promise.reject(new Error("This test's server is its fakes")),
);

export function openTestSession(options: TestOptions) {
  const device = fakeDevice();
  const binding = options.binding ?? memoryBinding();
  const session = openSession({
    data: options.data ?? fakeData(binding).data,
    binding,
    device,
    api: unreachableApi,
    accounts: options.accounts,
    keys: options.keys ?? fakeKeys(options.accounts.who),
  });
  return { session, device, binding };
}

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

export async function waitForEncryption<Kind extends PassphraseState["kind"]>(
  opened: Pick<OpenedSession, "session">,
  kind: Kind,
): Promise<SignedIn & { encryption: Extract<PassphraseState, { kind: Kind }> }> {
  await waitFor(
    () => opened.session.kind === "signed-in" && opened.session.encryption.kind === kind,
  );
  return opened.session as SignedIn & { encryption: Extract<PassphraseState, { kind: Kind }> };
}

export const waitForSyncing = (opened: Pick<OpenedSession, "session">) =>
  waitForEncryption(opened, "ready");

// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vite-plus/test";
import {
  createAccountKey,
  RECORD_FORMAT,
  unlockAccountKey,
  WrongPassphraseError,
} from "./db/encryption";
import { memorySessionCache } from "./accounts";
import type { SavedSession } from "./accounts";
import { memoryDeviceKeys } from "./keys";
import { version } from "@byearlybird/starling-protocol/test-utils";
import {
  accountKeys,
  ada,
  fakeAccounts,
  fakeKeys,
  fakeRelay,
  grace,
  openTestClient,
  passphrases,
  pulledSpaces,
  reopenableStorage,
  resetSpaces,
  storeNote,
  unlockedFor,
  waitFor,
  waitForEncryption,
  waitForSession,
  waitForSyncing,
} from "./test-utils";

beforeEach(resetSpaces);

test("a signed-in device holding the account's key syncs its personal space, sending only ciphertext", async () => {
  const { relay, state } = fakeRelay();
  const accounts = fakeAccounts(ada);
  const { client, session } = await openTestClient({ accounts, relay });
  try {
    expect(await waitForSyncing(client)).toEqual({
      kind: "signed-in",
      account: ada,
      confirmed: true,
      encryption: { kind: "ready" },
    });
    await waitFor(() => pulledSpaces(relay).has("space-ada"));
    expect(session.read()).toEqual({ account: ada });
    // Asking the server who is signed in also names the space to sync.
    expect(accounts.current).toHaveBeenCalledTimes(1);
    await client.space.insert("notes", { id: "n1", body: "Crash on launch" });
    await waitFor(() => state.pushed.has("space-ada"));
    const sent = relay.push.mock.calls.flatMap(([{ records }]) => records);
    expect(
      sent.every(
        (record) =>
          record.kind === "write" &&
          record.format === RECORD_FORMAT &&
          record.keyID === accountKeys[ada.userID]!.key.keyID,
      ),
    ).toBe(true);
    expect(JSON.stringify(sent)).not.toContain("Crash on launch");
  } finally {
    await client.close();
  }
  expect(state.feeds.size).toBe(0);
});

test("a device without the account's key is locked until it unlocks with the passphrase", async () => {
  const { relay } = fakeRelay();
  const deviceKeys = memoryDeviceKeys();
  const { client } = await openTestClient({ accounts: fakeAccounts(ada), relay, deviceKeys });
  try {
    expect(await waitForEncryption(client, "locked")).toEqual({
      kind: "signed-in",
      account: ada,
      confirmed: true,
      encryption: { kind: "locked", resetElsewhere: false },
    });
    await expect(client.encryption.unlock("not ada's passphrase")).rejects.toThrow(
      WrongPassphraseError,
    );
    expect(relay.pull).not.toHaveBeenCalled();

    await client.encryption.unlock(passphrases[ada.userID]!);
    expect(client.session).toMatchObject({ kind: "signed-in", encryption: { kind: "ready" } });
    await waitFor(() => pulledSpaces(relay).has("space-ada"));
    expect((await deviceKeys.read())?.key.keyID).toBe(accountKeys[ada.userID]!.key.keyID);
  } finally {
    await client.close();
  }
});

test("an account without a key sets one up with a passphrase, and syncs the new space it starts", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who, {});
  const { relay } = fakeRelay();
  const deviceKeys = memoryDeviceKeys();
  const { client } = await openTestClient({ accounts, keys, relay, deviceKeys });
  try {
    await waitForEncryption(client, "needs-passphrase");
    await expect(client.encryption.setUpPassphrase("short")).rejects.toThrow(
      "at least 12 characters",
    );
    expect(keys.save).not.toHaveBeenCalled();

    // The save names the account's new space, so it syncs there even if asking the server again fails.
    accounts.current.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await client.encryption.setUpPassphrase("a long new passphrase");
    const [bundle, replaces] = keys.save.mock.calls[0]!;
    expect(replaces).toBeNull();
    await waitFor(() => pulledSpaces(relay).has(`space-ada+${bundle.keyID}`));
    expect(pulledSpaces(relay).has("space-ada")).toBe(false);
    expect((await deviceKeys.read())?.key.keyID).toBe(bundle.keyID);
  } finally {
    await client.close();
  }
});

test("setting up loses to another device that set up first, and then asks for that device's passphrase", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who, {});
  const { client } = await openTestClient({
    accounts,
    keys,
    relay: fakeRelay().relay,
    deviceKeys: memoryDeviceKeys(),
  });
  try {
    await waitForEncryption(client, "needs-passphrase");
    keys.bundles[ada.userID] = accountKeys[ada.userID]!.bundle;
    await expect(client.encryption.setUpPassphrase("a long new passphrase")).rejects.toThrow(
      "changed on another device",
    );
    await waitForEncryption(client, "locked");
  } finally {
    await client.close();
  }
});

test("a forgotten passphrase starts over with a new key, deleting this device's data but keeping the key", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const deviceKeys = memoryDeviceKeys();
  const { relay } = fakeRelay();
  const { client, device } = await openTestClient({
    accounts,
    keys,
    relay,
    storage,
    deviceKeys,
  });
  try {
    await waitForEncryption(client, "locked");
    await client.encryption.resetPassphrase("a long new passphrase");
    expect(device.clearData).toHaveBeenCalledTimes(1);
    const [bundle, replaces] = keys.save.mock.calls[0]!;
    expect(replaces).toBe(accountKeys[ada.userID]!.bundle.keyID);
    expect(await deviceKeys.read()).toMatchObject({
      userID: ada.userID,
      key: { keyID: bundle.keyID },
    });
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(relay.push).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("after a reset on another device, this one never syncs the old key, and unlocking the new one removes its data", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { bundle } = await createAccountKey("the reset passphrase", ada.userID, {
    iterations: 1000,
  });
  await keys.save(bundle, keys.bundles[ada.userID]!.keyID);
  const { relay } = fakeRelay();
  const { client, device } = await openTestClient({
    accounts,
    keys,
    relay,
    storage,
    deviceKeys: unlockedFor(ada),
  });
  try {
    expect(await waitForEncryption(client, "locked")).toMatchObject({
      encryption: { resetElsewhere: true },
    });
    expect(relay.push).not.toHaveBeenCalled();
    await client.encryption.unlock("the reset passphrase");
    await waitFor(() => device.clearData.mock.calls.length > 0);
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(relay.push).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("after a reset on another device, a key the server could not be asked about stays unchecked until it can", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { bundle } = await createAccountKey("the reset passphrase", ada.userID, {
    iterations: 1000,
  });
  await keys.save(bundle, keys.bundles[ada.userID]!.keyID);
  // The server confirms the session, then cannot be reached for the key.
  keys.read.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { relay } = fakeRelay();
  const { client, device } = await openTestClient({
    accounts,
    keys,
    relay,
    storage,
    deviceKeys: unlockedFor(ada),
    session: memorySessionCache({ account: ada }),
  });
  try {
    await waitFor(() => keys.read.mock.calls.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The old key never syncs the new space, so nothing is taken for a reset before the server says so.
    expect([...pulledSpaces(relay)].filter((spaceID) => spaceID !== ada.spaceID)).toEqual([]);
    expect(device.clearData).not.toHaveBeenCalled();
    globalThis.dispatchEvent(new Event("online"));
    expect(await waitForEncryption(client, "locked")).toMatchObject({
      encryption: { resetElsewhere: true },
    });
    expect(device.clearData).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("after a reset on another device, a saved session asks for the new passphrase before removing its data", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { bundle } = await createAccountKey("the reset passphrase", ada.userID, {
    iterations: 1000,
  });
  await keys.save(bundle, keys.bundles[ada.userID]!.keyID);
  // The server answers after the device has read its key, as it does on a network slower than the device's storage.
  const answered = accounts.current.getMockImplementation()!;
  accounts.current.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return answered();
  });
  const { relay } = fakeRelay();
  const { client, device } = await openTestClient({
    accounts,
    keys,
    relay,
    storage,
    deviceKeys: unlockedFor(ada),
    // Saved before the reset, so it names the old space.
    session: memorySessionCache({ account: ada }),
  });
  try {
    expect(await waitForEncryption(client, "locked")).toMatchObject({
      encryption: { resetElsewhere: true },
    });
    // Until the server answered, the device synced its old space; the old key never syncs the new one.
    expect(pulledSpaces(relay)).toEqual(new Set([ada.spaceID]));
    expect(device.clearData).not.toHaveBeenCalled();
    await client.encryption.unlock("the reset passphrase");
    await waitFor(() => device.clearData.mock.calls.length > 0);
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(pulledSpaces(relay)).toEqual(new Set([ada.spaceID]));
  } finally {
    await client.close();
  }
});

test("changing the passphrase keeps the key", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { client } = await openTestClient({ accounts, keys, relay: fakeRelay().relay });
  try {
    await waitForSyncing(client);
    await expect(
      client.encryption.changePassphrase("not the passphrase", "a long new passphrase"),
    ).rejects.toThrow(WrongPassphraseError);
    await client.encryption.changePassphrase(passphrases[ada.userID]!, "a long new passphrase");
    const [bundle, replaces] = keys.save.mock.calls[0]!;
    expect(bundle.keyID).toBe(accountKeys[ada.userID]!.key.keyID);
    expect(replaces).toBe(bundle.keyID);
    expect((await unlockAccountKey(bundle, "a long new passphrase", ada.userID)).keyID).toBe(
      bundle.keyID,
    );
    expect(client.session).toMatchObject({ kind: "signed-in", encryption: { kind: "ready" } });
  } finally {
    await client.close();
  }
});

test("the space reports when sync needs a newer version of the app", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const newer = fakeRelay();
  newer.state.epoch = 2;
  const { client } = await openTestClient({
    accounts: fakeAccounts(ada),
    relay: newer.relay,
    storage,
  });
  try {
    await waitFor(() => client.space.status.kind === "update-required");
  } finally {
    await client.close();
  }
});

test("signed-out devices keep their data locally, then sign in with an emailed code and it joins the account", async () => {
  const storage = reopenableStorage();
  await storeNote(storage);
  const accounts = fakeAccounts(null);
  const { relay, state } = fakeRelay();
  const { client, session } = await openTestClient({ accounts, relay, storage });
  const states: string[] = [];
  try {
    await waitForSession(client, "signed-out");
    client.subscribe(() => states.push(client.session.kind));
    expect(relay.pull).not.toHaveBeenCalled();
    await expect(client.actions.requestCode("nobody@example.com")).rejects.toThrow("Unknown email");
    await client.actions.requestCode("ada@example.com");
    await expect(client.actions.verifyCode("ada@example.com", "000000")).rejects.toThrow("wrong");
    await client.actions.verifyCode("ada@example.com", "123456");
    expect(session.read()).toEqual({ account: ada });
    await waitFor(() => state.pushed.has("space-ada"));
    expect(states).toEqual(["starting", "signed-in"]);
  } finally {
    await client.close();
  }
});

test("data left by another account leaves the device when someone else signs in, before anything syncs", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const { relay } = fakeRelay();
  const { client, device } = await openTestClient({
    accounts: fakeAccounts(grace),
    relay,
    storage,
  });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length === 1);
    expect(relay.pull).not.toHaveBeenCalled();
    expect(relay.push).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("data bound to another space leaves before anything syncs, even when this device holds the signed-in account's key", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const { relay } = fakeRelay();
  // Grace's key on a device whose data synced with Ada's space, as a deletion that failed partway would leave it.
  const { client, device } = await openTestClient({
    accounts: fakeAccounts(grace),
    relay,
    storage,
    deviceKeys: unlockedFor(grace),
  });
  try {
    // As after a reset elsewhere: the data goes, and the session and key stay.
    await waitFor(() => device.clearData.mock.calls.length === 1);
    expect(relay.push).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("data that never synced leaves when another account signs in after the session ended, though the device holds no key", async () => {
  const storage = reopenableStorage();
  await storeNote(storage);
  const { relay, state } = fakeRelay();
  const { client, device } = await openTestClient({
    accounts: fakeAccounts(null, grace),
    relay,
    storage,
    session: memorySessionCache({ account: ada }),
    deviceKeys: memoryDeviceKeys(),
  });
  try {
    await waitForSession(client, "ended");
    await client.actions.verifyCode("grace@example.com", "123456");
    expect(device.resetLocalData).toHaveBeenCalledTimes(1);
    expect(client.session.kind).toBe("ended");
    expect(state.pushed.size).toBe(0);
  } finally {
    await client.close();
  }
});

test("data that never synced leaves when the server confirms another account than the saved session's", async () => {
  const storage = reopenableStorage();
  await storeNote(storage);
  const { relay, state } = fakeRelay();
  const { client, device, session } = await openTestClient({
    accounts: fakeAccounts(grace),
    relay,
    storage,
    session: memorySessionCache({ account: ada }),
    deviceKeys: memoryDeviceKeys(),
  });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length === 1);
    expect(session.read()).toEqual({ account: ada });
    expect(state.pushed.size).toBe(0);
  } finally {
    await client.close();
  }
});

test("data bound to another account stays while the server cannot confirm who is signed in", async () => {
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  const saved: SavedSession = { account: grace };
  const { relay, state } = fakeRelay();
  state.offline = true;
  const { client, device } = await openTestClient({
    accounts: fakeAccounts(undefined),
    relay,
    storage,
    session: memorySessionCache(saved),
    deviceKeys: unlockedFor(grace),
  });
  try {
    expect(await waitForSyncing(client)).toEqual({
      kind: "signed-in",
      account: grace,
      confirmed: false,
      encryption: { kind: "ready" },
    });
    // Long enough for the start to find the data bound to Ada's space.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(device.clearData).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("signing in saves the session before data syncs, so the device knows it holds the account's data", async () => {
  const offline = fakeRelay();
  offline.state.offline = true;
  const { client, session } = await openTestClient({
    accounts: fakeAccounts(ada),
    relay: offline.relay,
  });
  try {
    await waitFor(() => offline.relay.pull.mock.calls.length > 0);
    expect(session.read()).toEqual({ account: ada });
  } finally {
    await client.close();
  }
});

test("a session the server ended removes this device's data, as signing out does, when nothing is unsynced", async () => {
  const { client, device } = await openTestClient({
    accounts: fakeAccounts(null),
    relay: fakeRelay().relay,
    session: memorySessionCache({ account: ada }),
  });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length > 0);
    expect(client.session.kind).toBe("starting");
  } finally {
    await client.close();
  }
});

test("a session that ended before changes synced keeps them until the user signs in again to sync them, or removes them", async () => {
  const saved: SavedSession = { account: ada };
  const storage = reopenableStorage();
  const { relay, state } = fakeRelay();
  await storeNote(storage, ada);
  // The relay refuses an ended session's requests, as it refuses an unreachable device's.
  state.offline = true;

  const removing = await openTestClient({
    accounts: fakeAccounts(null),
    relay,
    storage,
    session: memorySessionCache(saved),
  });
  try {
    expect(await waitForSession(removing.client, "ended")).toEqual({
      kind: "ended",
      account: ada,
    });
    expect(await removing.client.actions.hasUnsyncedChanges()).toBe(true);
    expect(removing.device.resetLocalData).not.toHaveBeenCalled();
    await removing.client.actions.removeLocalData();
    expect(removing.device.resetLocalData).toHaveBeenCalledTimes(1);
  } finally {
    await removing.client.close();
  }

  const { client, device } = await openTestClient({
    accounts: fakeAccounts(null),
    relay,
    storage,
    session: memorySessionCache(saved),
  });
  try {
    await waitForSession(client, "ended");
    await client.actions.requestCode("ada@example.com");
    expect(state.pushed.has("space-ada")).toBe(false);
    state.offline = false;
    await client.actions.verifyCode("ada@example.com", "123456");
    await waitFor(() => state.pushed.has("space-ada"));
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("a session that ends while the app is open is noticed when the relay refuses it, and its data leaves when nothing is unsynced", async () => {
  const { relay, state } = fakeRelay();
  const accounts = fakeAccounts(ada);
  const { client, device } = await openTestClient({ accounts, relay });
  try {
    await waitForSyncing(client);
    await waitFor(() => pulledSpaces(relay).has("space-ada"));
    // The server ends the session, as by expiry, and announces a change the device then asks for.
    await accounts.signOut();
    state.signedOut = true;
    state.feeds.get("space-ada")!({ kind: "head", head: version(1) });
    await waitFor(() => device.resetLocalData.mock.calls.length > 0);
    expect(client.space.status.kind).toBe("stopped");
  } finally {
    await client.close();
  }
});

test("a session that ends while the app is open keeps changes that have not synced", async () => {
  const { relay, state } = fakeRelay();
  const accounts = fakeAccounts(ada);
  const { client, device } = await openTestClient({ accounts, relay });
  try {
    await waitForSyncing(client);
    await accounts.signOut();
    state.signedOut = true;
    await client.space.insert("notes", { id: "n1", body: "Written as the session ended" });
    expect(await waitForSession(client, "ended")).toEqual({ kind: "ended", account: ada });
    expect(client.space.status.kind).toBe("stopped");
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("a relay that refuses a session the server still knows changes nothing", async () => {
  const { relay, state } = fakeRelay();
  const accounts = fakeAccounts(ada);
  const { client, device } = await openTestClient({ accounts, relay });
  try {
    await waitForSyncing(client);
    state.signedOut = true;
    await client.space.insert("notes", { id: "n1", body: "Still signed in" });
    await waitFor(() => accounts.current.mock.calls.length > 1);
    expect(client.session.kind).toBe("signed-in");
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("a device without a key whose session ended finds out when it asks for the account's key", async () => {
  // The server knows the session when first asked who is signed in, and not by the time the key is read.
  const accounts = fakeAccounts(null);
  accounts.current.mockResolvedValueOnce(ada);
  const { client, device } = await openTestClient({
    accounts,
    relay: fakeRelay().relay,
    deviceKeys: memoryDeviceKeys(),
  });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length > 0);
    expect(accounts.current).toHaveBeenCalledTimes(2);
  } finally {
    await client.close();
  }
});

test("offline devices with a saved session keep syncing its space, and fresh ones sync nothing", async () => {
  const online = fakeRelay();
  const storage = reopenableStorage();
  await storeNote(storage, ada);
  online.state.offline = true;
  const saved: SavedSession = { account: ada };

  const offline = await openTestClient({
    accounts: fakeAccounts(undefined),
    relay: online.relay,
    storage,
    session: memorySessionCache(saved),
  });
  const fresh = fakeRelay();
  const freshDevice = await openTestClient({
    accounts: fakeAccounts(undefined),
    relay: fresh.relay,
  });
  try {
    // The stored note goes first, so the attempt fails at its push.
    await waitFor(() =>
      online.relay.push.mock.calls.some(([{ spaceID }]) => spaceID === "space-ada"),
    );
    expect(offline.session.read()).toEqual(saved);
    expect(freshDevice.client.session).toEqual({ kind: "starting", account: null });
    expect(fresh.relay.push).not.toHaveBeenCalled();
    expect(fresh.relay.pull).not.toHaveBeenCalled();
  } finally {
    await offline.client.close();
    await freshDevice.client.close();
  }
});

test("a session the server could not confirm at start is confirmed once the server is reachable", async () => {
  const accounts = fakeAccounts(ada);
  accounts.current.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { client } = await openTestClient({
    accounts,
    relay: fakeRelay().relay,
    deviceKeys: unlockedFor(ada),
  });
  try {
    await waitFor(() => accounts.current.mock.calls.length === 1);
    expect(client.session).toMatchObject({ kind: "starting", account: null });
    globalThis.dispatchEvent(new Event("online"));
    expect(await waitForSyncing(client)).toMatchObject({ confirmed: true });
  } finally {
    await client.close();
  }
});

test("signing out ends the session, then removes this device's data", async () => {
  const accounts = fakeAccounts(ada);
  const { client, device } = await openTestClient({ accounts, relay: fakeRelay().relay });
  try {
    await waitForSyncing(client);
    await client.actions.signOut();
    expect(accounts.signOut).toHaveBeenCalledTimes(1);
    expect(device.resetLocalData).toHaveBeenCalledTimes(1);
  } finally {
    await client.close();
  }
});

test("a session that cannot reach the server keeps its data when signing out fails", async () => {
  const accounts = fakeAccounts(ada);
  accounts.signOut.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { client, device } = await openTestClient({ accounts, relay: fakeRelay().relay });
  try {
    await waitForSyncing(client);
    await expect(client.actions.signOut()).rejects.toThrow("Failed to fetch");
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    await client.close();
  }
});

test("deleting the account removes this device's data only once the server has deleted it", async () => {
  const accounts = fakeAccounts(ada);
  accounts.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { client, device } = await openTestClient({ accounts, relay: fakeRelay().relay });
  try {
    await waitForSyncing(client);
    await expect(client.actions.deleteAccount()).rejects.toThrow("Failed to fetch");
    expect(device.resetLocalData).not.toHaveBeenCalled();
    await client.actions.deleteAccount();
    expect(accounts.who()).toBeNull();
    expect(device.resetLocalData).toHaveBeenCalledTimes(1);
  } finally {
    await client.close();
  }
});

test("a tab that unlocks the key tells the others, which sync with it too", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const deviceKeys = memoryDeviceKeys();
  const storage = reopenableStorage();
  const first = await openTestClient({
    accounts,
    keys,
    relay: fakeRelay().relay,
    storage,
    deviceKeys,
  });
  const second = await openTestClient({
    accounts,
    keys,
    relay: fakeRelay().relay,
    storage,
    deviceKeys,
  });
  try {
    await waitForEncryption(first.client, "locked");
    await waitForEncryption(second.client, "locked");
    await first.client.encryption.unlock(passphrases[ada.userID]!);
    await waitForSyncing(second.client);
  } finally {
    await first.client.close();
    await second.client.close();
  }
});

test("actions refuse the states they do not belong to, and a closed session stops notifying", async () => {
  const { client } = await openTestClient({
    accounts: fakeAccounts(null),
    relay: fakeRelay().relay,
  });
  const listener = vi.fn();
  client.subscribe(listener);
  await waitForSession(client, "signed-out");
  await expect(client.encryption.unlock("a long passphrase")).rejects.toThrow("Sign in first");
  await expect(client.encryption.setUpPassphrase("a long passphrase")).rejects.toThrow(
    "Sign in first",
  );
  await client.close();
  listener.mockClear();
  await client.space.insert("notes", { id: "after", body: "" }).catch(() => {});
  expect(listener).not.toHaveBeenCalled();
});

test("a device that never synced starts syncing its saved session's space before the server confirms it", async () => {
  const { relay, state } = fakeRelay();
  let reachable = false;
  const accounts = fakeAccounts(ada);
  accounts.current.mockImplementation(async () => {
    await waitFor(() => reachable);
    return ada;
  });
  const { client } = await openTestClient({
    accounts,
    relay,
    session: memorySessionCache({ account: ada }),
  });
  try {
    await waitFor(() => pulledSpaces(relay).has("space-ada"));
    expect(client.session).toEqual({
      kind: "signed-in",
      account: ada,
      confirmed: false,
      encryption: { kind: "ready" },
    });
    const feed = state.feeds.get("space-ada");
    reachable = true;
    await waitFor(() => client.session.kind === "signed-in" && client.session.confirmed);
    // The confirmed session names the same space, so sync carries on rather than starting again.
    expect(state.feeds.get("space-ada")).toBe(feed);
  } finally {
    await client.close();
  }
});

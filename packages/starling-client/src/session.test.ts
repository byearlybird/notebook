// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { createAccountKey, unlockAccountKey, WrongPassphraseError } from "./account-key";
import { memorySessionCache } from "./accounts";
import type { SavedSession } from "./accounts";
import { memoryDeviceKeys } from "./keys";
import {
  accountKeys,
  ada,
  fakeAccounts,
  fakeData,
  fakeKeys,
  grace,
  openTestSession,
  passphrases,
  resetSpaces,
  unlockedFor,
  waitFor,
  waitForEncryption,
  waitForSession,
  waitForSyncing,
} from "./test-utils";

beforeEach(resetSpaces);

test("a signed-in device holding the account's key syncs its personal space with that key", async () => {
  const { data, state } = fakeData();
  const accounts = fakeAccounts(ada);
  const { session, saved } = openTestSession({ accounts, data });
  try {
    expect(await waitForSyncing(session)).toEqual({
      kind: "signed-in",
      account: ada,
      confirmed: true,
      encryption: { kind: "ready" },
    });
    await waitFor(() => state.synced.has("space-ada"));
    expect(saved.read()).toEqual({ account: ada });
    // Asking the server who is signed in also names the space to sync.
    expect(accounts.current).toHaveBeenCalledTimes(1);
    expect(data.startSync).toHaveBeenCalledWith(accountKeys[ada.userID]!.key, ada.spaceID);
  } finally {
    session.close();
  }
});

test("a device without the account's key is locked until it unlocks with the passphrase", async () => {
  const { data, state } = fakeData();
  const deviceKeys = memoryDeviceKeys();
  const { session } = openTestSession({ accounts: fakeAccounts(ada), data, deviceKeys });
  try {
    expect(await waitForEncryption(session, "locked")).toEqual({
      kind: "signed-in",
      account: ada,
      confirmed: true,
      encryption: { kind: "locked", resetElsewhere: false },
    });
    await expect(session.encryption.unlock("not ada's passphrase")).rejects.toThrow(
      WrongPassphraseError,
    );
    expect(data.startSync).not.toHaveBeenCalled();

    await session.encryption.unlock(passphrases[ada.userID]!);
    expect(session.session).toMatchObject({ kind: "signed-in", encryption: { kind: "ready" } });
    await waitFor(() => state.synced.has("space-ada"));
    expect((await deviceKeys.read())?.key.keyID).toBe(accountKeys[ada.userID]!.key.keyID);
  } finally {
    session.close();
  }
});

test("an account without a key sets one up with a passphrase, and syncs the new space it starts", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who, {});
  const { data, state } = fakeData();
  const deviceKeys = memoryDeviceKeys();
  const { session } = openTestSession({ accounts, keys, data, deviceKeys });
  try {
    await waitForEncryption(session, "needs-passphrase");
    await expect(session.encryption.setUpPassphrase("short")).rejects.toThrow(
      "at least 12 characters",
    );
    expect(keys.save).not.toHaveBeenCalled();

    // The save names the account's new space, so it syncs there even if asking the server again fails.
    accounts.current.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await session.encryption.setUpPassphrase("a long new passphrase");
    const [bundle, replaces] = keys.save.mock.calls[0]!;
    expect(replaces).toBeNull();
    await waitFor(() => state.synced.has(`space-ada+${bundle.keyID}`));
    expect(state.synced.has("space-ada")).toBe(false);
    expect((await deviceKeys.read())?.key.keyID).toBe(bundle.keyID);
  } finally {
    session.close();
  }
});

test("setting up loses to another device that set up first, and then asks for that device's passphrase", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who, {});
  const { session } = openTestSession({ accounts, keys, deviceKeys: memoryDeviceKeys() });
  try {
    await waitForEncryption(session, "needs-passphrase");
    keys.bundles[ada.userID] = accountKeys[ada.userID]!.bundle;
    await expect(session.encryption.setUpPassphrase("a long new passphrase")).rejects.toThrow(
      "changed on another device",
    );
    await waitForEncryption(session, "locked");
  } finally {
    session.close();
  }
});

test("a forgotten passphrase starts over with a new key, deleting this device's data but keeping the key", async () => {
  const { data, state } = fakeData({ boundTo: ada.spaceID, pending: true });
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const deviceKeys = memoryDeviceKeys();
  const { session, device } = openTestSession({ accounts, keys, data, deviceKeys });
  try {
    await waitForEncryption(session, "locked");
    await session.encryption.resetPassphrase("a long new passphrase");
    expect(device.clearData).toHaveBeenCalledTimes(1);
    const [bundle, replaces] = keys.save.mock.calls[0]!;
    expect(replaces).toBe(accountKeys[ada.userID]!.bundle.keyID);
    expect(await deviceKeys.read()).toMatchObject({
      userID: ada.userID,
      key: { keyID: bundle.keyID },
    });
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(state.synced.size).toBe(0);
  } finally {
    session.close();
  }
});

test("after a reset on another device, this one never syncs the old key, and unlocking the new one removes its data", async () => {
  const { data, state } = fakeData({ boundTo: ada.spaceID, pending: true });
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { bundle } = await createAccountKey("the reset passphrase", ada.userID, {
    iterations: 1000,
  });
  await keys.save(bundle, keys.bundles[ada.userID]!.keyID);
  const { session, device } = openTestSession({
    accounts,
    keys,
    data,
    deviceKeys: unlockedFor(ada),
  });
  try {
    expect(await waitForEncryption(session, "locked")).toMatchObject({
      encryption: { resetElsewhere: true },
    });
    expect(state.synced.size).toBe(0);
    await session.encryption.unlock("the reset passphrase");
    await waitFor(() => device.clearData.mock.calls.length > 0);
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(state.synced.size).toBe(0);
  } finally {
    session.close();
  }
});

test("after a reset on another device, a key the server could not be asked about stays unchecked until it can", async () => {
  const { data } = fakeData({ boundTo: ada.spaceID, pending: true });
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { bundle } = await createAccountKey("the reset passphrase", ada.userID, {
    iterations: 1000,
  });
  await keys.save(bundle, keys.bundles[ada.userID]!.keyID);
  // The server confirms the session, then cannot be reached for the key.
  keys.read.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { session, device } = openTestSession({
    accounts,
    keys,
    data,
    deviceKeys: unlockedFor(ada),
    saved: memorySessionCache({ account: ada }),
  });
  try {
    await waitFor(() => keys.read.mock.calls.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The old key never syncs the new space, so nothing is taken for a reset before the server says so.
    expect(data.startSync.mock.calls.every(([, spaceID]) => spaceID === ada.spaceID)).toBe(true);
    expect(device.clearData).not.toHaveBeenCalled();
    globalThis.dispatchEvent(new Event("online"));
    expect(await waitForEncryption(session, "locked")).toMatchObject({
      encryption: { resetElsewhere: true },
    });
    expect(device.clearData).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

test("after a reset on another device, a saved session asks for the new passphrase before removing its data", async () => {
  const { data, state } = fakeData({ boundTo: ada.spaceID, pending: true });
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
  const { session, device } = openTestSession({
    accounts,
    keys,
    data,
    deviceKeys: unlockedFor(ada),
    // Saved before the reset, so it names the old space.
    saved: memorySessionCache({ account: ada }),
  });
  try {
    expect(await waitForEncryption(session, "locked")).toMatchObject({
      encryption: { resetElsewhere: true },
    });
    // Until the server answered, the device synced its old space; the old key never syncs the new one.
    expect(state.synced).toEqual(new Set([ada.spaceID]));
    expect(device.clearData).not.toHaveBeenCalled();
    await session.encryption.unlock("the reset passphrase");
    await waitFor(() => device.clearData.mock.calls.length > 0);
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(state.synced).toEqual(new Set([ada.spaceID]));
  } finally {
    session.close();
  }
});

test("changing the passphrase keeps the key", async () => {
  const accounts = fakeAccounts(ada);
  const keys = fakeKeys(accounts.who);
  const { session } = openTestSession({ accounts, keys });
  try {
    await waitForSyncing(session);
    await expect(
      session.encryption.changePassphrase("not the passphrase", "a long new passphrase"),
    ).rejects.toThrow(WrongPassphraseError);
    await session.encryption.changePassphrase(passphrases[ada.userID]!, "a long new passphrase");
    const [bundle, replaces] = keys.save.mock.calls[0]!;
    expect(bundle.keyID).toBe(accountKeys[ada.userID]!.key.keyID);
    expect(replaces).toBe(bundle.keyID);
    expect((await unlockAccountKey(bundle, "a long new passphrase", ada.userID)).keyID).toBe(
      bundle.keyID,
    );
    expect(session.session).toMatchObject({ kind: "signed-in", encryption: { kind: "ready" } });
  } finally {
    session.close();
  }
});

test("signed-out devices sync nothing, then sign in with an emailed code and their data joins the account", async () => {
  const { data, state } = fakeData({ pending: true });
  const accounts = fakeAccounts(null);
  const { session, saved } = openTestSession({ accounts, data });
  const states: string[] = [];
  try {
    await waitForSession(session, "signed-out");
    session.subscribe(() => states.push(session.session.kind));
    expect(data.startSync).not.toHaveBeenCalled();
    await expect(session.actions.requestCode("nobody@example.com")).rejects.toThrow(
      "Unknown email",
    );
    await session.actions.requestCode("ada@example.com");
    await expect(session.actions.verifyCode("ada@example.com", "000000")).rejects.toThrow("wrong");
    await session.actions.verifyCode("ada@example.com", "123456");
    expect(saved.read()).toEqual({ account: ada });
    await waitFor(() => state.synced.has("space-ada"));
    expect(states).toEqual(["starting", "signed-in"]);
  } finally {
    session.close();
  }
});

test("data left by another account leaves the device when someone else signs in, before anything syncs", async () => {
  const { data, state } = fakeData({ boundTo: ada.spaceID, pending: true });
  const { session, device } = openTestSession({ accounts: fakeAccounts(grace), data });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length === 1);
    expect(state.synced.size).toBe(0);
  } finally {
    session.close();
  }
});

test("data bound to another space leaves before anything syncs, even when this device holds the signed-in account's key", async () => {
  const { data, state } = fakeData({ boundTo: ada.spaceID, pending: true });
  // Grace's key on a device whose data synced with Ada's space, as a deletion that failed partway would leave it.
  const { session, device } = openTestSession({
    accounts: fakeAccounts(grace),
    data,
    deviceKeys: unlockedFor(grace),
  });
  try {
    // As after a reset elsewhere: the data goes, and the session and key stay.
    await waitFor(() => device.clearData.mock.calls.length === 1);
    expect(state.synced.size).toBe(0);
  } finally {
    session.close();
  }
});

test("data that never synced leaves when another account signs in after the session ended, though the device holds no key", async () => {
  const { data, state } = fakeData({ pending: true });
  const { session, device } = openTestSession({
    accounts: fakeAccounts(null, grace),
    data,
    saved: memorySessionCache({ account: ada }),
    deviceKeys: memoryDeviceKeys(),
  });
  try {
    await waitForSession(session, "ended");
    await session.actions.verifyCode("grace@example.com", "123456");
    expect(device.resetLocalData).toHaveBeenCalledTimes(1);
    expect(session.session.kind).toBe("ended");
    expect(state.synced.size).toBe(0);
  } finally {
    session.close();
  }
});

test("data that never synced leaves when the server confirms another account than the saved session's", async () => {
  const { data, state } = fakeData({ pending: true });
  const { session, device, saved } = openTestSession({
    accounts: fakeAccounts(grace),
    data,
    saved: memorySessionCache({ account: ada }),
    deviceKeys: memoryDeviceKeys(),
  });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length === 1);
    expect(saved.read()).toEqual({ account: ada });
    expect(state.synced.size).toBe(0);
  } finally {
    session.close();
  }
});

test("data bound to another account stays while the server cannot confirm who is signed in", async () => {
  const { data } = fakeData({ boundTo: ada.spaceID, pending: true });
  const { session, device } = openTestSession({
    accounts: fakeAccounts(undefined),
    data,
    saved: memorySessionCache({ account: grace }),
    deviceKeys: unlockedFor(grace),
  });
  try {
    expect(await waitForSyncing(session)).toEqual({
      kind: "signed-in",
      account: grace,
      confirmed: false,
      encryption: { kind: "ready" },
    });
    // Long enough for the start to find the data bound to Ada's space.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(data.startSync).toHaveBeenCalled();
    expect(device.resetLocalData).not.toHaveBeenCalled();
    expect(device.clearData).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

test("signing in saves the session before data syncs, so the device knows it holds the account's data", async () => {
  const { data } = fakeData();
  const saved = memorySessionCache();
  let savedAtStart: SavedSession | null | undefined;
  data.startSync.mockImplementationOnce(async () => {
    savedAtStart = saved.read();
  });
  const { session } = openTestSession({ accounts: fakeAccounts(ada), data, saved });
  try {
    await waitFor(() => savedAtStart !== undefined);
    expect(savedAtStart).toEqual({ account: ada });
  } finally {
    session.close();
  }
});

test("a session the server ended removes this device's data, as signing out does, when nothing is unsynced", async () => {
  const { session, device } = openTestSession({
    accounts: fakeAccounts(null),
    saved: memorySessionCache({ account: ada }),
  });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length > 0);
    expect(session.session.kind).toBe("starting");
  } finally {
    session.close();
  }
});

test("a session that ended before changes synced keeps them until the user signs in again to sync them, or removes them", async () => {
  const saved: SavedSession = { account: ada };

  const removing = openTestSession({
    accounts: fakeAccounts(null),
    data: fakeData({ boundTo: ada.spaceID, pending: true }).data,
    saved: memorySessionCache(saved),
  });
  try {
    expect(await waitForSession(removing.session, "ended")).toEqual({
      kind: "ended",
      account: ada,
    });
    expect(await removing.session.actions.hasUnsyncedChanges()).toBe(true);
    expect(removing.device.resetLocalData).not.toHaveBeenCalled();
    await removing.session.actions.removeLocalData();
    expect(removing.device.resetLocalData).toHaveBeenCalledTimes(1);
  } finally {
    removing.session.close();
  }

  const { data, state } = fakeData({ boundTo: ada.spaceID, pending: true });
  const { session, device } = openTestSession({
    accounts: fakeAccounts(null),
    data,
    saved: memorySessionCache(saved),
  });
  try {
    await waitForSession(session, "ended");
    await session.actions.requestCode("ada@example.com");
    expect(state.synced.size).toBe(0);
    await session.actions.verifyCode("ada@example.com", "123456");
    await waitFor(() => state.synced.has("space-ada"));
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

test("a session that ends while the app is open is noticed when the server refuses a sync, and its data leaves when nothing is unsynced", async () => {
  const { data, state, refuse } = fakeData();
  const accounts = fakeAccounts(ada);
  const { session, device } = openTestSession({ accounts, data });
  try {
    await waitForSyncing(session);
    await waitFor(() => state.syncing === ada.spaceID);
    // The server ends the session, as by expiry, which the device finds at its next sync.
    await accounts.signOut();
    refuse();
    await waitFor(() => device.resetLocalData.mock.calls.length > 0);
  } finally {
    session.close();
  }
});

test("a session that ends while the app is open keeps changes that have not synced", async () => {
  const { data, state, refuse } = fakeData();
  const accounts = fakeAccounts(ada);
  const { session, device } = openTestSession({ accounts, data });
  try {
    await waitForSyncing(session);
    await accounts.signOut();
    state.pending = true;
    refuse();
    expect(await waitForSession(session, "ended")).toEqual({ kind: "ended", account: ada });
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

test("a sync refused for a session the server still knows changes nothing", async () => {
  const { data, state, refuse } = fakeData();
  const accounts = fakeAccounts(ada);
  const { session, device } = openTestSession({ accounts, data });
  try {
    await waitForSyncing(session);
    state.pending = true;
    refuse();
    await waitFor(() => accounts.current.mock.calls.length > 1);
    expect(session.session.kind).toBe("signed-in");
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

test("a device without a key whose session ended finds out when it asks for the account's key", async () => {
  // The server knows the session when first asked who is signed in, and not by the time the key is read.
  const accounts = fakeAccounts(null);
  accounts.current.mockResolvedValueOnce(ada);
  const { session, device } = openTestSession({ accounts, deviceKeys: memoryDeviceKeys() });
  try {
    await waitFor(() => device.resetLocalData.mock.calls.length > 0);
    expect(accounts.current).toHaveBeenCalledTimes(2);
  } finally {
    session.close();
  }
});

test("offline devices with a saved session keep syncing its space, and fresh ones sync nothing", async () => {
  const kept = fakeData({ boundTo: ada.spaceID, pending: true });
  const saved: SavedSession = { account: ada };
  const offline = openTestSession({
    accounts: fakeAccounts(undefined),
    data: kept.data,
    saved: memorySessionCache(saved),
  });
  const fresh = fakeData();
  const freshDevice = openTestSession({ accounts: fakeAccounts(undefined), data: fresh.data });
  try {
    await waitFor(() => kept.state.syncing === ada.spaceID);
    expect(offline.saved.read()).toEqual(saved);
    expect(freshDevice.session.session).toEqual({ kind: "starting", account: null });
    expect(fresh.data.startSync).not.toHaveBeenCalled();
  } finally {
    offline.session.close();
    freshDevice.session.close();
  }
});

test("a session the server could not confirm at start is confirmed once the server is reachable", async () => {
  const accounts = fakeAccounts(ada);
  accounts.current.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { session } = openTestSession({ accounts, deviceKeys: unlockedFor(ada) });
  try {
    await waitFor(() => accounts.current.mock.calls.length === 1);
    expect(session.session).toMatchObject({ kind: "starting", account: null });
    globalThis.dispatchEvent(new Event("online"));
    expect(await waitForSyncing(session)).toMatchObject({ confirmed: true });
  } finally {
    session.close();
  }
});

test("signing out ends the session, then removes this device's data", async () => {
  const accounts = fakeAccounts(ada);
  const { session, device } = openTestSession({ accounts });
  try {
    await waitForSyncing(session);
    await session.actions.signOut();
    expect(accounts.signOut).toHaveBeenCalledTimes(1);
    expect(device.resetLocalData).toHaveBeenCalledTimes(1);
  } finally {
    session.close();
  }
});

test("a session that cannot reach the server keeps its data when signing out fails", async () => {
  const accounts = fakeAccounts(ada);
  accounts.signOut.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { session, device } = openTestSession({ accounts });
  try {
    await waitForSyncing(session);
    await expect(session.actions.signOut()).rejects.toThrow("Failed to fetch");
    expect(device.resetLocalData).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

test("deleting the account removes this device's data only once the server has deleted it", async () => {
  const accounts = fakeAccounts(ada);
  accounts.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { session, device } = openTestSession({ accounts });
  try {
    await waitForSyncing(session);
    await expect(session.actions.deleteAccount()).rejects.toThrow("Failed to fetch");
    expect(device.resetLocalData).not.toHaveBeenCalled();
    await session.actions.deleteAccount();
    expect(accounts.who()).toBeNull();
    expect(device.resetLocalData).toHaveBeenCalledTimes(1);
  } finally {
    session.close();
  }
});

test("actions refuse the states they do not belong to, and a closed session stops notifying", async () => {
  const { data, refuse } = fakeData();
  const { session } = openTestSession({ accounts: fakeAccounts(null), data });
  const listener = vi.fn();
  session.subscribe(listener);
  await waitForSession(session, "signed-out");
  await expect(session.encryption.unlock("a long passphrase")).rejects.toThrow("Sign in first");
  await expect(session.encryption.setUpPassphrase("a long passphrase")).rejects.toThrow(
    "Sign in first",
  );
  session.close();
  listener.mockClear();
  refuse();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(listener).not.toHaveBeenCalled();
});

test("a device that never synced starts syncing its saved session's space before the server confirms it", async () => {
  const { data, state } = fakeData();
  let reachable = false;
  const accounts = fakeAccounts(ada);
  accounts.current.mockImplementation(async () => {
    await waitFor(() => reachable);
    return ada;
  });
  const { session } = openTestSession({
    accounts,
    data,
    saved: memorySessionCache({ account: ada }),
  });
  try {
    await waitFor(() => state.syncing === ada.spaceID);
    expect(session.session).toEqual({
      kind: "signed-in",
      account: ada,
      confirmed: false,
      encryption: { kind: "ready" },
    });
    const starts = data.startSync.mock.calls.length;
    reachable = true;
    await waitFor(() => session.session.kind === "signed-in" && session.session.confirmed);
    // The confirmed session names the same space, so sync carries on rather than starting again.
    expect(data.startSync.mock.calls.length).toBe(starts);
  } finally {
    session.close();
  }
});

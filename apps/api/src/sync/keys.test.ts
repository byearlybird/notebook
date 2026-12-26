import { env } from "cloudflare:workers";
import { expect, mock, spyOn, test } from "bun:test";
import { newSpaceID } from "@studio/contract/ids";
import type { SpaceID } from "@studio/contract/ids";
import type { User } from "@studio/contract";
import { createKeys } from "./keys";

const bundle = (keyID: string) => ({
  version: 1,
  keyID,
  kdf: { name: "PBKDF2", hash: "SHA-256", iterations: 1000, salt: "c2FsdA" },
  iv: "aXY",
  wrappedKey: "a2V5",
});

async function account(email: string, appIDs: string[] = ["notes"]) {
  const userID = crypto.randomUUID();
  const spaceIDs = new Map(appIDs.map((appID) => [appID, newSpaceID()]));
  await env.ACCOUNTS.batch([
    env.ACCOUNTS.prepare("INSERT INTO users (id, email, created_at_ms) VALUES (?, ?, ?)").bind(
      userID,
      email,
      Date.now(),
    ),
    ...[...spaceIDs].map(([appID, spaceID]) =>
      env.ACCOUNTS.prepare("INSERT INTO spaces (user_id, app_id, space_id) VALUES (?, ?, ?)").bind(
        userID,
        appID,
        spaceID,
      ),
    ),
  ]);
  const spaceIn = (appID: string): User => ({ userID, email, spaceID: spaceIDs.get(appID)! });
  return { spaceIn, spaceIDs: [...spaceIDs.values()] };
}

const spaceOf = (userID: string, appID: string) =>
  env.ACCOUNTS.prepare("SELECT space_id FROM spaces WHERE user_id = ? AND app_id = ?")
    .bind(userID, appID)
    .first<{ space_id: string }>();

test("a new key is saved even when deleting the old space fails", async () => {
  const ada = (await account("ada-key-delete-fails@example.com")).spaceIn("notes");
  const deleteSpace = mock((spaceID: SpaceID): Promise<void> =>
    Promise.reject(new Error(`Durable Objects are down for ${spaceID}`)),
  );
  const keys = createKeys({ db: env.ACCOUNTS, appID: "notes", deleteSpace });
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await keys.saveBundle(ada, bundle("k1"), null)).toEqual({
      kind: "saved",
      account: { ...ada, spaceID: expect.any(String) },
    });
    expect(deleteSpace).toHaveBeenCalledWith(ada.spaceID);
    expect(error).toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }

  expect(await keys.bundleFor(ada.userID)).toEqual(bundle("k1"));
  expect((await spaceOf(ada.userID, "notes"))!.space_id).not.toBe(ada.spaceID);
});

test("a new key deletes the account's space in every app, and only the saving app gets a new one", async () => {
  const ada = await account("ada-two-apps@example.com", ["notes", "meals"]);
  const deleteSpace = mock(async (_spaceID: SpaceID) => {});
  const keys = createKeys({ db: env.ACCOUNTS, appID: "notes", deleteSpace });
  const saved = await keys.saveBundle(ada.spaceIn("notes"), bundle("k1"), null);
  if (saved.kind !== "saved") throw new Error("Expected the key to save");

  expect(deleteSpace.mock.calls.map(([spaceID]) => spaceID).sort()).toEqual(
    [...ada.spaceIDs].sort(),
  );
  expect((await spaceOf(saved.account.userID, "notes"))!.space_id).toBe(saved.account.spaceID);
  expect(await spaceOf(saved.account.userID, "meals")).toBeNull();

  deleteSpace.mockClear();
  const lost = await keys.saveBundle(saved.account, bundle("k2"), "stale");
  expect(lost).toEqual({ kind: "conflict" });
  expect(deleteSpace).not.toHaveBeenCalled();
  expect((await spaceOf(saved.account.userID, "notes"))!.space_id).toBe(saved.account.spaceID);
});

import { env } from "cloudflare:workers";
import { expect, mock, spyOn, test } from "bun:test";
import type { SpaceID } from "@studio/contract/ids";
import { createAccounts } from "./accounts";

async function user(email: string): Promise<string> {
  const userID = crypto.randomUUID();
  await env.ACCOUNTS.prepare("INSERT INTO users (id, email, created_at_ms) VALUES (?, ?, 0)")
    .bind(userID, email)
    .run();
  return userID;
}

function testAccounts(appID: string) {
  const deleteSpace = mock(async (_spaceID: SpaceID) => {});
  return { accounts: createAccounts({ db: env.ACCOUNTS, appID, deleteSpace }), deleteSpace };
}

test("a user has one space of its own in each app, made when it is first opened there", async () => {
  const notes = testAccounts("notes").accounts;
  const meals = testAccounts("meals").accounts;
  const ada = await user("ada-spaces@example.com");
  expect(await notes.spaceFor(ada)).toBeUndefined();

  const inNotes = await notes.openSpace(ada);
  expect(await notes.openSpace(ada)).toBe(inNotes);
  expect(await notes.spaceFor(ada)).toBe(inNotes);
  expect(await meals.spaceFor(ada)).toBeUndefined();

  expect(await meals.openSpace(ada)).not.toBe(inNotes);
  expect(await notes.openSpace(await user("grace-spaces@example.com"))).not.toBe(inNotes);
});

test("deleting an account removes its key and its spaces in every app, and no one else's", async () => {
  const notes = testAccounts("notes");
  const meals = testAccounts("meals");
  const ada = await user("ada-accounts-deleted@example.com");
  const grace = await user("grace-accounts-kept@example.com");
  const inNotes = await notes.accounts.openSpace(ada);
  const inMeals = await meals.accounts.openSpace(ada);
  const kept = await notes.accounts.openSpace(grace);
  await env.ACCOUNTS.prepare(
    "INSERT INTO account_keys (user_id, key_id, bundle, updated_at_ms) VALUES (?, 'k1', '{}', 0)",
  )
    .bind(ada)
    .run();

  await notes.accounts.deleteAccount(ada);
  expect(notes.deleteSpace.mock.calls.map(([spaceID]) => spaceID).sort()).toEqual(
    [inNotes, inMeals].sort(),
  );
  expect(await notes.accounts.spaceFor(ada)).toBeUndefined();
  expect(await meals.accounts.spaceFor(ada)).toBeUndefined();
  expect(
    await env.ACCOUNTS.prepare("SELECT 1 FROM account_keys WHERE user_id = ?").bind(ada).first(),
  ).toBeNull();
  expect(await notes.accounts.spaceFor(grace)).toBe(kept);
});

test("an account is deleted even when deleting a space's records fails", async () => {
  const { accounts, deleteSpace } = testAccounts("notes");
  const ada = await user("ada-delete-fails@example.com");
  await accounts.openSpace(ada);
  deleteSpace.mockRejectedValueOnce(new Error("Durable Objects are down"));
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    await accounts.deleteAccount(ada);
    expect(error).toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
  expect(await accounts.spaceFor(ada)).toBeUndefined();
});

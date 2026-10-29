import { env } from "cloudflare:workers";
import { expect, test, vi } from "vite-plus/test";
import { newSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import type { User } from "@byearlybird/starling-protocol/account";
import { createKeys } from "./keys";

const bundle = (keyID: string) => ({
  version: 1,
  keyID,
  kdf: { name: "PBKDF2", hash: "SHA-256", iterations: 1000, salt: "c2FsdA" },
  iv: "aXY",
  wrappedKey: "a2V5",
});

/** An account row of its own, so each test starts from a space with no bundle. */
async function account(email: string): Promise<User> {
  const userID = crypto.randomUUID();
  const spaceID = newSpaceID();
  await env.ACCOUNTS.prepare(
    "INSERT INTO users (id, email, space_id, created_at_ms) VALUES (?, ?, ?, ?)",
  )
    .bind(userID, email, spaceID, Date.now())
    .run();
  return { userID, email, spaceID };
}

test("a new key is saved even when deleting the old space fails", async () => {
  const ada = await account("ada-delete-fails@example.com");
  const deleteSpace = vi.fn((spaceID: SpaceID): Promise<void> =>
    Promise.reject(new Error(`Durable Objects are down for ${spaceID}`)),
  );
  const keys = createKeys({ db: env.ACCOUNTS, deleteSpace });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await keys.saveBundle(ada, bundle("k1"), null)).toEqual({
      ok: true,
      value: { kind: "saved", account: { ...ada, spaceID: expect.any(String) } },
    });
    expect(deleteSpace).toHaveBeenCalledWith(ada.spaceID);
    expect(error).toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }

  // The save committed: the bundle is readable and the account has moved on.
  expect(await keys.bundleFor(ada.userID)).toEqual(bundle("k1"));
  const row = await env.ACCOUNTS.prepare("SELECT space_id FROM users WHERE id = ?")
    .bind(ada.userID)
    .first<{ space_id: string }>();
  expect(row!.space_id).not.toBe(ada.spaceID);
});

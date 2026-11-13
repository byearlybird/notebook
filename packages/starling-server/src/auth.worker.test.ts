import { env } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { createAuth } from "./auth";
import type { CodeCheck, CodeRequestLimits } from "./auth";
import type { Email } from "./email";
import type { ParseError, Result } from "@studio/utils";

const HOUR_MS = 60 * 60_000;

// The database lasts for the whole file, so each test starts from empty tables.
beforeEach(async () => {
  await env.ACCOUNTS.batch(
    [
      "sessions",
      "spaces",
      "account_keys",
      "users",
      "sign_in_codes",
      "code_requests",
      "sign_in_attempts",
    ].map((table) => env.ACCOUNTS.prepare(`DELETE FROM ${table}`)),
  );
});

/** The session a code check opened; fails the test when it opened none. */
function signedIn(check: Result<CodeCheck, ParseError>) {
  if (!check.ok || check.value.kind !== "signed-in") throw new Error("Expected to sign in");
  return check.value;
}

function testAuth(codeRequestLimits: CodeRequestLimits = "enforced", appID = "notes") {
  const sent: Email[] = [];
  let nowMs = Date.UTC(2026, 0, 1);
  const deleteSpace = vi.fn(async (_spaceID: SpaceID) => {});
  const auth = createAuth({
    db: env.ACCOUNTS,
    sendEmail: async (email) => {
      sent.push(email);
    },
    appID,
    appName: "Notes",
    deleteSpace,
    codeRequestLimits,
    nowMs: () => nowMs,
  });
  return {
    auth,
    sent,
    deleteSpace,
    advance: (ms: number) => {
      nowMs += ms;
    },
    /** The code in the latest email to `to`. */
    codeFor: (to: string) => sent.findLast((email) => email.to === to)!.text.match(/\b\d{6}\b/)![0],
  };
}

test("a code emailed to an address signs in to one account and one space, whatever the letter case", async () => {
  const { auth, sent, codeFor } = testAuth();
  expect(await auth.requestCode(" Ada@Example.com ", "ip")).toEqual({
    ok: true,
    value: { kind: "sent" },
  });
  expect(sent).toHaveLength(1);
  expect(sent[0]!.to).toBe("ada@example.com");
  expect(sent[0]!.subject).toContain(codeFor("ada@example.com"));
  const first = signedIn(await auth.verifyCode("ada@example.com", codeFor("ada@example.com")));
  expect(first.account.email).toBe("ada@example.com");
  expect(await auth.accountForSession(first.sessionToken)).toEqual(first.account);

  await auth.requestCode("ADA@example.com", "ip");
  const second = signedIn(await auth.verifyCode("ada@example.com", codeFor("ada@example.com")));
  expect(second.account).toEqual(first.account);
  expect(second.sessionToken).not.toBe(first.sessionToken);

  await auth.requestCode("grace@example.com", "ip");
  const other = signedIn(await auth.verifyCode("grace@example.com", codeFor("grace@example.com")));
  expect(other.account.spaceID).not.toBe(first.account.spaceID);
});

test("codes work once, expire, are replaced by newer ones, and stop working after five wrong guesses", async () => {
  const { auth, codeFor, advance } = testAuth();
  const email = "ada@example.com";
  const wrong = (code: string) => (code === "000000" ? "000001" : "000000");
  await auth.requestCode(email, "ip");
  const used = codeFor(email);
  expect(await auth.verifyCode(email, used)).toMatchObject({
    ok: true,
    value: { kind: "signed-in" },
  });
  expect(await auth.verifyCode(email, used)).toEqual({ ok: true, value: { kind: "invalid" } });

  await auth.requestCode(email, "ip");
  const replaced = codeFor(email);
  await auth.requestCode(email, "ip");
  if (replaced !== codeFor(email))
    expect(await auth.verifyCode(email, replaced)).toEqual({
      ok: true,
      value: { kind: "invalid" },
    });
  advance(10 * 60_000);
  expect(await auth.verifyCode(email, codeFor(email))).toEqual({
    ok: true,
    value: { kind: "invalid" },
  });

  await auth.requestCode(email, "ip");
  const code = codeFor(email);
  for (let i = 0; i < 4; i++)
    expect(await auth.verifyCode(email, wrong(code))).toEqual({
      ok: true,
      value: { kind: "invalid" },
    });
  expect(await auth.verifyCode(email, code)).toMatchObject({
    ok: true,
    value: { kind: "signed-in" },
  });
  await auth.requestCode(email, "ip");
  const guessed = codeFor(email);
  for (let i = 0; i < 5; i++) await auth.verifyCode(email, wrong(guessed));
  expect(await auth.verifyCode(email, guessed)).toEqual({ ok: true, value: { kind: "invalid" } });
});

test("guesses sent at once still get five tries at a code between them", async () => {
  const { auth, codeFor } = testAuth();
  const email = "ada@example.com";
  await auth.requestCode(email, "ip");
  const code = codeFor(email);
  const wrong = code === "000000" ? "000001" : "000000";
  const checks = await Promise.all([
    ...Array.from({ length: 5 }, () => auth.verifyCode(email, wrong)),
    auth.verifyCode(email, code),
  ]);
  expect(checks.filter((check) => check.ok && check.value.kind === "signed-in")).toHaveLength(0);
});

test("an email gets twenty guesses a day, however many codes it is sent", async () => {
  const { auth, codeFor, advance } = testAuth();
  const email = "ada@example.com";
  const wrong = (code: string) => (code === "000000" ? "000001" : "000000");
  for (let i = 0; i < 4; i++) {
    await auth.requestCode(email, `ip-${i}`);
    for (let j = 0; j < 5; j++) await auth.verifyCode(email, wrong(codeFor(email)));
  }
  await auth.requestCode(email, "ip-4");
  expect(await auth.verifyCode(email, codeFor(email))).toEqual({
    ok: true,
    value: { kind: "invalid" },
  });

  advance(24 * HOUR_MS);
  await auth.requestCode(email, "ip-5");
  expect(await auth.verifyCode(email, codeFor(email))).toMatchObject({
    ok: true,
    value: { kind: "signed-in" },
  });
});

test("code requests are limited per email and per IP within an hour", async () => {
  const { auth, sent, advance } = testAuth();
  for (let i = 0; i < 5; i++)
    expect(await auth.requestCode("ada@example.com", `ip-${i}`)).toEqual({
      ok: true,
      value: { kind: "sent" },
    });
  expect(await auth.requestCode("ada@example.com", "fresh-ip")).toEqual({
    ok: true,
    value: { kind: "rate-limited", retryAfterMs: HOUR_MS },
  });
  advance(HOUR_MS);
  expect(await auth.requestCode("ada@example.com", "fresh-ip")).toEqual({
    ok: true,
    value: { kind: "sent" },
  });

  for (let i = 0; i < 20; i++) await auth.requestCode(`user-${i}@example.com`, "shared-ip");
  advance(1000);
  expect(await auth.requestCode("someone@example.com", "shared-ip")).toEqual({
    ok: true,
    value: { kind: "rate-limited", retryAfterMs: HOUR_MS - 1000 },
  });
  expect(sent).toHaveLength(26);
});

test("with code request limits off, every well-formed request is sent a code", async () => {
  const { auth, sent } = testAuth("off");
  for (let i = 0; i < 6; i++)
    expect(await auth.requestCode("ada@example.com", "shared-ip")).toEqual({
      ok: true,
      value: { kind: "sent" },
    });
  expect(sent).toHaveLength(6);
});

test("sessions end when signed out or after ninety days unused", async () => {
  const { auth, codeFor, advance } = testAuth();
  const signIn = async () => {
    await auth.requestCode("ada@example.com", "ip");
    const result = signedIn(await auth.verifyCode("ada@example.com", codeFor("ada@example.com")));
    return result.sessionToken;
  };
  const signedOut = await signIn();
  const expiring = await signIn();
  await auth.signOut(signedOut);
  expect(await auth.accountForSession(signedOut)).toBeUndefined();
  expect(await auth.accountForSession(expiring)).toBeDefined();
  advance(90 * 24 * HOUR_MS);
  expect(await auth.accountForSession(expiring)).toBeUndefined();
  expect(await auth.accountForSession("unknown")).toBeUndefined();
  expect(await auth.accountForSession(null)).toBeUndefined();
});

test("a session in use is extended to ninety days from then, at most once a day", async () => {
  const { auth, codeFor, advance } = testAuth();
  await auth.requestCode("ada@example.com", "ip");
  const { account, sessionToken, expiresAtMs } = signedIn(
    await auth.verifyCode("ada@example.com", codeFor("ada@example.com")),
  );
  advance(23 * HOUR_MS);
  expect(await auth.renewSession(sessionToken)).toEqual({ account, renewedUntilMs: undefined });
  advance(HOUR_MS);
  expect(await auth.renewSession(sessionToken)).toEqual({
    account,
    renewedUntilMs: expiresAtMs + 24 * HOUR_MS,
  });
  expect(await auth.renewSession(sessionToken)).toEqual({ account, renewedUntilMs: undefined });

  // Past the first expiry, the extended session still works; unused for ninety days, it ends for good.
  advance(89 * 24 * HOUR_MS + HOUR_MS);
  expect(await auth.accountForSession(sessionToken)).toBeDefined();
  advance(24 * HOUR_MS);
  expect(await auth.accountForSession(sessionToken)).toBeUndefined();
  expect(await auth.renewSession(sessionToken)).toBeUndefined();
  expect(await auth.renewSession("unknown")).toBeUndefined();
  expect(await auth.renewSession(null)).toBeUndefined();
});

test("malformed emails and codes are rejected before anything is stored or sent", async () => {
  const { auth, sent } = testAuth();
  for (const email of [
    "",
    "ada",
    "ada@example",
    "a b@example.com",
    7,
    `${"a".repeat(250)}@example.com`,
  ]) {
    expect(await auth.requestCode(email, "ip")).toEqual({
      ok: false,
      error: { kind: "invalid", label: "email address" },
    });
  }
  for (const code of ["12345", "1234567", "abcdef", 123456]) {
    expect(await auth.verifyCode("ada@example.com", code)).toMatchObject({
      ok: false,
      error: { kind: "invalid" },
    });
  }
  expect(sent).toEqual([]);
});

test("a code request fails with the provider's error when the email cannot be sent", async () => {
  const auth = createAuth({
    db: env.ACCOUNTS,
    sendEmail: async () => {
      throw new Error("Provider is down");
    },
    appID: "notes",
    appName: "Notes",
    deleteSpace: async () => {},
  });
  await expect(auth.requestCode("ada@example.com", "ip")).rejects.toThrow("Provider is down");
});

test("sign-in emails name the app", async () => {
  const sent: Email[] = [];
  const auth = createAuth({
    db: env.ACCOUNTS,
    sendEmail: async (email) => {
      sent.push(email);
    },
    appID: "notes",
    appName: "Notes",
    deleteSpace: async () => {},
  });
  await auth.requestCode("ada@example.com", "ip");
  expect(sent[0]!.subject).toMatch(/^\d{6} is your Notes sign-in code$/);
});

test("an account signs in to each app sharing the database with a space of its own there", async () => {
  const notes = testAuth("enforced", "notes");
  const meals = testAuth("enforced", "meals");
  await notes.auth.requestCode("ada@example.com", "ip");
  const inNotes = signedIn(
    await notes.auth.verifyCode("ada@example.com", notes.codeFor("ada@example.com")),
  );
  await meals.auth.requestCode("ada@example.com", "ip");
  const inMeals = signedIn(
    await meals.auth.verifyCode("ada@example.com", meals.codeFor("ada@example.com")),
  );

  expect(inMeals.account.userID).toBe(inNotes.account.userID);
  expect(inMeals.account.spaceID).not.toBe(inNotes.account.spaceID);
  expect(await meals.auth.accountForSession(inMeals.sessionToken)).toEqual(inMeals.account);
  // Each session is the app's that signed in, but answers for the account's space in whichever app asks.
  expect(await notes.auth.accountForSession(inMeals.sessionToken)).toEqual(inNotes.account);

  // A new key saved in Notes removes the account's space in Meals, which `me` then replaces.
  await env.ACCOUNTS.prepare("DELETE FROM spaces WHERE app_id = 'meals'").run();
  expect(await meals.auth.accountForSession(inMeals.sessionToken)).toBeUndefined();
  const renewed = await meals.auth.renewSession(inMeals.sessionToken);
  expect(renewed!.account.userID).toBe(inMeals.account.userID);
  expect(renewed!.account.spaceID).not.toBe(inMeals.account.spaceID);
  expect(await meals.auth.accountForSession(inMeals.sessionToken)).toEqual(renewed!.account);
});

test("deleting an account removes its sessions, key and spaces in every app, and its email starts a new account", async () => {
  const notes = testAuth("enforced", "notes");
  const meals = testAuth("enforced", "meals");
  const signIn = async ({ auth, codeFor }: typeof notes, email: string) => {
    await auth.requestCode(email, "ip");
    return signedIn(await auth.verifyCode(email, codeFor(email)));
  };
  const inNotes = await signIn(notes, "ada@example.com");
  const inMeals = await signIn(meals, "ada@example.com");
  const grace = await signIn(notes, "grace@example.com");
  await env.ACCOUNTS.prepare(
    "INSERT INTO account_keys (user_id, key_id, bundle, updated_at_ms) VALUES (?, 'k1', '{}', 0)",
  )
    .bind(inNotes.account.userID)
    .run();

  expect(await notes.auth.deleteAccount(null)).toEqual({ kind: "signed-out" });
  expect(await notes.auth.deleteAccount("unknown")).toEqual({ kind: "signed-out" });
  expect(notes.deleteSpace).not.toHaveBeenCalled();

  expect(await notes.auth.deleteAccount(inNotes.sessionToken)).toEqual({ kind: "deleted" });
  expect(notes.deleteSpace.mock.calls.map(([spaceID]) => spaceID).sort()).toEqual(
    [inNotes.account.spaceID, inMeals.account.spaceID].sort(),
  );
  expect(await notes.auth.accountForSession(inNotes.sessionToken)).toBeUndefined();
  expect(await meals.auth.renewSession(inMeals.sessionToken)).toBeUndefined();
  for (const table of ["users", "spaces", "sessions", "account_keys"] as const) {
    const column = table === "users" ? "id" : "user_id";
    expect(
      await env.ACCOUNTS.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ?`)
        .bind(inNotes.account.userID)
        .first(),
    ).toBeNull();
  }
  expect(await notes.auth.accountForSession(grace.sessionToken)).toEqual(grace.account);
  expect(await notes.auth.deleteAccount(inNotes.sessionToken)).toEqual({ kind: "signed-out" });

  const again = await signIn(notes, "ada@example.com");
  expect(again.account.userID).not.toBe(inNotes.account.userID);
  expect(again.account.spaceID).not.toBe(inNotes.account.spaceID);
});

test("an account is deleted even when deleting a space's records fails", async () => {
  const { auth, codeFor, deleteSpace } = testAuth();
  await auth.requestCode("ada@example.com", "ip");
  const ada = signedIn(await auth.verifyCode("ada@example.com", codeFor("ada@example.com")));
  deleteSpace.mockRejectedValueOnce(new Error("Durable Objects are down"));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await auth.deleteAccount(ada.sessionToken)).toEqual({ kind: "deleted" });
    expect(error).toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
  expect(await auth.accountForSession(ada.sessionToken)).toBeUndefined();
});

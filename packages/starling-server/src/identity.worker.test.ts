import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vite-plus/test";
import { createIdentities } from "./identity";
import type { CodeCheck, CodeRequestLimits, Identities } from "./identity";
import type { Email } from "./email";
import type { ParseError, Result } from "@studio/utils";

const HOUR_MS = 60 * 60_000;

beforeEach(async () => {
  await env.ACCOUNTS.batch(
    [
      "sessions",
      "spaces",
      "account_keys",
      "identities",
      "users",
      "sign_in_codes",
      "code_requests",
      "sign_in_attempts",
    ].map((table) => env.ACCOUNTS.prepare(`DELETE FROM ${table}`)),
  );
});

function signedIn(check: Result<CodeCheck, ParseError>) {
  if (!check.ok || check.value.kind !== "signed-in") throw new Error("Expected to sign in");
  return check.value;
}

/** A request carrying the session a `Set-Cookie` value set, or none. */
const withSession = (setCookie: string | null) =>
  new Request("http://localhost/", {
    headers: setCookie === null ? {} : { cookie: setCookie.split(";")[0]! },
  });

const verify = (identities: Identities, email: unknown, code: unknown) =>
  identities.verifyCode(withSession(null), email, code);

const expiresAtMs = (setCookie: string) => Date.parse(setCookie.match(/Expires=([^;]+)/)![1]!);

function testIdentities(codeRequestLimits: CodeRequestLimits = "enforced") {
  const sent: Email[] = [];
  let nowMs = Date.UTC(2026, 0, 1);
  const identities = createIdentities({
    db: env.ACCOUNTS,
    sendEmail: async (email) => {
      sent.push(email);
    },
    appName: "Notes",
    codeRequestLimits,
    nowMs: () => nowMs,
  });
  return {
    identities,
    sent,
    advance: (ms: number) => {
      nowMs += ms;
    },
    codeFor: (to: string) => sent.findLast((email) => email.to === to)!.text.match(/\b\d{6}\b/)![0],
  };
}

test("a code emailed to an address signs in as one user, whatever the letter case", async () => {
  const { identities, sent, codeFor } = testIdentities();
  expect(await identities.requestCode(" Ada@Example.com ", "ip")).toEqual({
    ok: true,
    value: { kind: "sent" },
  });
  expect(sent).toHaveLength(1);
  expect(sent[0]!.to).toBe("ada@example.com");
  expect(sent[0]!.subject).toContain(codeFor("ada@example.com"));
  const first = signedIn(await verify(identities, "ada@example.com", codeFor("ada@example.com")));
  expect(first.identity.email).toBe("ada@example.com");
  expect(await identities.identify(withSession(first.setCookie))).toEqual(first.identity);

  await identities.requestCode("ADA@example.com", "ip");
  const second = signedIn(await verify(identities, "ada@example.com", codeFor("ada@example.com")));
  expect(second.identity).toEqual(first.identity);
  expect(second.setCookie).not.toBe(first.setCookie);

  await identities.requestCode("grace@example.com", "ip");
  const other = signedIn(
    await verify(identities, "grace@example.com", codeFor("grace@example.com")),
  );
  expect(other.identity.userID).not.toBe(first.identity.userID);
});

test("codes work once, expire, are replaced by newer ones, and stop working after five wrong guesses", async () => {
  const { identities, codeFor, advance } = testIdentities();
  const email = "ada@example.com";
  const wrong = (code: string) => (code === "000000" ? "000001" : "000000");
  await identities.requestCode(email, "ip");
  const used = codeFor(email);
  expect(await verify(identities, email, used)).toMatchObject({
    ok: true,
    value: { kind: "signed-in" },
  });
  expect(await verify(identities, email, used)).toEqual({
    ok: true,
    value: { kind: "invalid" },
  });

  await identities.requestCode(email, "ip");
  const replaced = codeFor(email);
  await identities.requestCode(email, "ip");
  if (replaced !== codeFor(email))
    expect(await verify(identities, email, replaced)).toEqual({
      ok: true,
      value: { kind: "invalid" },
    });
  advance(10 * 60_000);
  expect(await verify(identities, email, codeFor(email))).toEqual({
    ok: true,
    value: { kind: "invalid" },
  });

  await identities.requestCode(email, "ip");
  const code = codeFor(email);
  for (let i = 0; i < 4; i++)
    expect(await verify(identities, email, wrong(code))).toEqual({
      ok: true,
      value: { kind: "invalid" },
    });
  expect(await verify(identities, email, code)).toMatchObject({
    ok: true,
    value: { kind: "signed-in" },
  });
  await identities.requestCode(email, "ip");
  const guessed = codeFor(email);
  for (let i = 0; i < 5; i++) await verify(identities, email, wrong(guessed));
  expect(await verify(identities, email, guessed)).toEqual({
    ok: true,
    value: { kind: "invalid" },
  });
});

test("guesses sent at once still get five tries at a code between them", async () => {
  const { identities, codeFor } = testIdentities();
  const email = "ada@example.com";
  await identities.requestCode(email, "ip");
  const code = codeFor(email);
  const wrong = code === "000000" ? "000001" : "000000";
  const checks = await Promise.all([
    ...Array.from({ length: 5 }, () => verify(identities, email, wrong)),
    verify(identities, email, code),
  ]);
  expect(checks.filter((check) => check.ok && check.value.kind === "signed-in")).toHaveLength(0);
});

test("an email gets twenty guesses a day, however many codes it is sent", async () => {
  const { identities, codeFor, advance } = testIdentities();
  const email = "ada@example.com";
  const wrong = (code: string) => (code === "000000" ? "000001" : "000000");
  for (let i = 0; i < 4; i++) {
    await identities.requestCode(email, `ip-${i}`);
    for (let j = 0; j < 5; j++) await verify(identities, email, wrong(codeFor(email)));
  }
  await identities.requestCode(email, "ip-4");
  expect(await verify(identities, email, codeFor(email))).toEqual({
    ok: true,
    value: { kind: "invalid" },
  });

  advance(24 * HOUR_MS);
  await identities.requestCode(email, "ip-5");
  expect(await verify(identities, email, codeFor(email))).toMatchObject({
    ok: true,
    value: { kind: "signed-in" },
  });
});

test("code requests are limited per email and per IP within an hour", async () => {
  const { identities, sent, advance } = testIdentities();
  for (let i = 0; i < 5; i++)
    expect(await identities.requestCode("ada@example.com", `ip-${i}`)).toEqual({
      ok: true,
      value: { kind: "sent" },
    });
  expect(await identities.requestCode("ada@example.com", "fresh-ip")).toEqual({
    ok: true,
    value: { kind: "rate-limited", retryAfterMs: HOUR_MS },
  });
  advance(HOUR_MS);
  expect(await identities.requestCode("ada@example.com", "fresh-ip")).toEqual({
    ok: true,
    value: { kind: "sent" },
  });

  for (let i = 0; i < 20; i++) await identities.requestCode(`user-${i}@example.com`, "shared-ip");
  advance(1000);
  expect(await identities.requestCode("someone@example.com", "shared-ip")).toEqual({
    ok: true,
    value: { kind: "rate-limited", retryAfterMs: HOUR_MS - 1000 },
  });
  expect(sent).toHaveLength(26);
});

test("with code request limits off, every well-formed request is sent a code", async () => {
  const { identities, sent } = testIdentities("off");
  for (let i = 0; i < 6; i++)
    expect(await identities.requestCode("ada@example.com", "shared-ip")).toEqual({
      ok: true,
      value: { kind: "sent" },
    });
  expect(sent).toHaveLength(6);
});

test("sessions end when signed out or after ninety days unused", async () => {
  const { identities, codeFor, advance } = testIdentities();
  const signIn = async () => {
    await identities.requestCode("ada@example.com", "ip");
    const result = signedIn(
      await verify(identities, "ada@example.com", codeFor("ada@example.com")),
    );
    return result.setCookie;
  };
  const signedOut = await signIn();
  const expiring = await signIn();
  await identities.signOut(withSession(signedOut));
  expect(await identities.identify(withSession(signedOut))).toBeUndefined();
  expect(await identities.identify(withSession(expiring))).toBeDefined();
  advance(90 * 24 * HOUR_MS);
  expect(await identities.identify(withSession(expiring))).toBeUndefined();
  expect(await identities.identify(withSession("session=unknown"))).toBeUndefined();
  expect(await identities.identify(withSession(null))).toBeUndefined();
});

test("a session in use is extended to ninety days from then, at most once a day", async () => {
  const { identities, codeFor, advance } = testIdentities();
  await identities.requestCode("ada@example.com", "ip");
  const { identity, setCookie } = signedIn(
    await verify(identities, "ada@example.com", codeFor("ada@example.com")),
  );
  advance(23 * HOUR_MS);
  expect(await identities.renewSession(withSession(setCookie))).toEqual({
    identity,
    setCookie: undefined,
  });
  advance(HOUR_MS);
  const renewed = await identities.renewSession(withSession(setCookie));
  expect(renewed!.identity).toEqual(identity);
  expect(renewed!.setCookie!.split(";")[0]).toBe(setCookie.split(";")[0]);
  expect(expiresAtMs(renewed!.setCookie!)).toBe(expiresAtMs(setCookie) + 24 * HOUR_MS);
  expect(await identities.renewSession(withSession(setCookie))).toEqual({
    identity,
    setCookie: undefined,
  });

  advance(89 * 24 * HOUR_MS + HOUR_MS);
  expect(await identities.identify(withSession(setCookie))).toBeDefined();
  advance(24 * HOUR_MS);
  expect(await identities.identify(withSession(setCookie))).toBeUndefined();
  expect(await identities.renewSession(withSession(setCookie))).toBeUndefined();
  expect(await identities.renewSession(withSession("session=unknown"))).toBeUndefined();
  expect(await identities.renewSession(withSession(null))).toBeUndefined();
});

test("malformed emails and codes are rejected before anything is stored or sent", async () => {
  const { identities, sent } = testIdentities();
  for (const email of [
    "",
    "ada",
    "ada@example",
    "a b@example.com",
    7,
    `${"a".repeat(250)}@example.com`,
  ]) {
    expect(await identities.requestCode(email, "ip")).toEqual({
      ok: false,
      error: { kind: "invalid", label: "email address" },
    });
  }
  for (const code of ["12345", "1234567", "abcdef", 123456]) {
    expect(await verify(identities, "ada@example.com", code)).toMatchObject({
      ok: false,
      error: { kind: "invalid" },
    });
  }
  expect(sent).toEqual([]);
});

test("a code request fails with the provider's error when the email cannot be sent", async () => {
  const identities = createIdentities({
    db: env.ACCOUNTS,
    sendEmail: async () => {
      throw new Error("Provider is down");
    },
    appName: "Notes",
  });
  await expect(identities.requestCode("ada@example.com", "ip")).rejects.toThrow("Provider is down");
});

test("sign-in emails name the app", async () => {
  const sent: Email[] = [];
  const identities = createIdentities({
    db: env.ACCOUNTS,
    sendEmail: async (email) => {
      sent.push(email);
    },
    appName: "Notes",
  });
  await identities.requestCode("ada@example.com", "ip");
  expect(sent[0]!.subject).toMatch(/^\d{6} is your Notes sign-in code$/);
});

test("ending a user's sessions signs out every device, and the user signs in again as itself", async () => {
  const { identities, codeFor } = testIdentities();
  const signIn = async (email: string) => {
    await identities.requestCode(email, "ip");
    return signedIn(await verify(identities, email, codeFor(email)));
  };
  const ada = await signIn("ada@example.com");
  const adaElsewhere = await signIn("ada@example.com");
  const grace = await signIn("grace@example.com");

  const cleared = await identities.endSessions(withSession(ada.setCookie), ada.identity.userID);
  expect(cleared).toContain("session=;");
  expect(await identities.identify(withSession(ada.setCookie))).toBeUndefined();
  expect(await identities.renewSession(withSession(adaElsewhere.setCookie))).toBeUndefined();
  expect(await identities.identify(withSession(grace.setCookie))).toEqual(grace.identity);
  expect((await signIn("ada@example.com")).identity).toEqual(ada.identity);
});

test("a deleted user's sessions end, and its email signs in as a new user", async () => {
  const { identities, codeFor } = testIdentities();
  const signIn = async (email: string) => {
    await identities.requestCode(email, "ip");
    return signedIn(await verify(identities, email, codeFor(email)));
  };
  const ada = await signIn("ada@example.com");

  await identities.deleteUser(ada.identity.userID);
  expect(await identities.identify(withSession(ada.setCookie))).toBeUndefined();
  expect((await signIn("ada@example.com")).identity.userID).not.toBe(ada.identity.userID);
});

test("a user that still has a space is not deleted", async () => {
  const { identities, codeFor } = testIdentities();
  await identities.requestCode("ada@example.com", "ip");
  const ada = signedIn(await verify(identities, "ada@example.com", codeFor("ada@example.com")));
  await env.ACCOUNTS.prepare(
    "INSERT INTO spaces (user_id, app_id, space_id) VALUES (?, 'notes', 'space')",
  )
    .bind(ada.identity.userID)
    .run();

  await expect(identities.deleteUser(ada.identity.userID)).rejects.toThrow("FOREIGN KEY");
  expect(await identities.identify(withSession(ada.setCookie))).toEqual(ada.identity);
});

test("a user is known by how it signed in, and keeps its ID if its address is later changed", async () => {
  const { identities, codeFor } = testIdentities();
  const signIn = async () => {
    await identities.requestCode("ada@example.com", "ip");
    return signedIn(await verify(identities, "ada@example.com", codeFor("ada@example.com")));
  };
  const first = await signIn();
  expect(
    await env.ACCOUNTS.prepare("SELECT provider, subject, user_id FROM identities").all(),
  ).toMatchObject({
    results: [{ provider: "email", subject: "ada@example.com", user_id: first.identity.userID }],
  });

  await env.ACCOUNTS.prepare("UPDATE users SET email = 'ada@new.example.com'").run();
  expect((await signIn()).identity).toEqual({
    userID: first.identity.userID,
    email: "ada@new.example.com",
  });
});

test("a user with no identity yet, as one made while the server was being replaced, signs in as itself", async () => {
  const { identities, codeFor } = testIdentities();
  await env.ACCOUNTS.prepare(
    "INSERT INTO users (id, email, created_at_ms) VALUES ('before', 'ada@example.com', 0)",
  ).run();

  await identities.requestCode("ada@example.com", "ip");
  const ada = signedIn(await verify(identities, "ada@example.com", codeFor("ada@example.com")));
  expect(ada.identity).toEqual({ userID: "before", email: "ada@example.com" });
});

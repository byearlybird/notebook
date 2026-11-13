import type { User } from "@byearlybird/starling-protocol/account";
import { newSpaceID } from "@byearlybird/starling-protocol/ids";
import type { SpaceID } from "@byearlybird/starling-protocol/ids";
import { Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import type { EmailSender } from "./email";

// Accounts sign in with a one-time code sent to their email; there are no
// passwords. Codes and session tokens are stored only as hashes. The schema
// is in ../migrations/.
//
// D1 has no interactive transactions, so each step that must be atomic is one
// statement or one batch, and conditions live in SQL rather than in reads
// followed by writes.

const CODE_LIFETIME_MS = 10 * 60_000;
const CODE_ATTEMPTS = 5;
// A guessed code has a one-in-a-million chance per attempt; these bound the
// attempts an attacker gets and the emails anyone can trigger.
const RATE_WINDOW_MS = 60 * 60_000;
const CODES_PER_EMAIL = 5;
const CODES_PER_IP = 20;
// Each new code brings fresh attempts, so without this an attacker rotating
// IPs gets CODES_PER_EMAIL * CODE_ATTEMPTS guesses every hour, without end:
// about one account in five within a year. Past this, a day's guesses at an
// email are refused until the oldest leaves the window.
const ATTEMPT_WINDOW_MS = 24 * 60 * 60_000;
const ATTEMPTS_PER_EMAIL = 20;
const SESSION_LIFETIME_MS = 90 * 24 * 60 * 60_000;
// A session in use is extended, so a device only signs in again after going unused for the whole
// lifetime: an ended session costs it its local data and the key it unlocked. At most once in
// this long, so most requests write nothing.
const SESSION_RENEWAL_INTERVAL_MS = 24 * 60 * 60_000;

type CodeRequest =
  | { readonly kind: "sent" }
  | { readonly kind: "rate-limited"; readonly retryAfterMs: number };
export type CodeCheck =
  | {
      readonly kind: "signed-in";
      readonly account: User;
      readonly sessionToken: string;
      readonly expiresAtMs: number;
    }
  | { readonly kind: "invalid" };
type AccountDeletion = { readonly kind: "deleted" } | { readonly kind: "signed-out" };

export type CodeRequestLimits = "enforced" | "off";

export type Auth = {
  /**
   * Emails a new sign-in code, replacing any earlier one, unless this email or
   * IP has asked too often. Fails, storing and sending nothing, for a malformed email.
   */
  requestCode(email: unknown, requesterIP: string): Promise<Result<CodeRequest, ParseError>>;
  /**
   * Exchanges a code for a new session, creating the account on first sign-in.
   * A code works once. Fails for a malformed email or code.
   */
  verifyCode(email: unknown, code: unknown): Promise<Result<CodeCheck, ParseError>>;
  /** The account a session token belongs to, or undefined for a missing, unknown or expired one. */
  accountForSession(sessionToken: string | null): Promise<User | undefined>;
  /**
   * The account as `accountForSession` finds it, extending its session to a full lifetime from
   * now unless it was signed in or extended within the last day. `renewedUntilMs` is the new
   * expiry, or undefined when the session was left as it was.
   */
  renewSession(
    sessionToken: string | null,
  ): Promise<{ account: User; renewedUntilMs: number | undefined } | undefined>;
  /** Ends a session. Unknown tokens are ignored. */
  signOut(sessionToken: string | null): Promise<void>;
  /**
   * Deletes the account a session belongs to: its sessions on every device, its key bundle and
   * its spaces in every app, with their records. `signed-out`, changing nothing, for a missing,
   * unknown or expired token. A space whose records could not be deleted is logged, not retried,
   * and the account is still deleted: nothing names the space or holds its key any more.
   */
  deleteAccount(sessionToken: string | null): Promise<AccountDeletion>;
};

type AuthOptions = {
  /** A D1 database with ../migrations/ applied. */
  db: D1Database;
  sendEmail: EmailSender;
  /** The app signing in, which gives each account a space of its own. */
  appID: string;
  /** Names the app in sign-in emails, as in "123456 is your Notes sign-in code". */
  appName: string;
  /** Deletes a space's records, once nothing names it. */
  deleteSpace: (spaceID: SpaceID) => Promise<void>;
  /** "off" sends a code to every well-formed request; for development only. */
  codeRequestLimits?: CodeRequestLimits;
  /** The current time; tests pass their own clock. */
  nowMs?: () => number;
};

/** An email address, trimmed and in lower case, so each address has one account. */
function parseEmail(value: unknown): Result<string, ParseError> {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return Err({ kind: "invalid", label: "email address" });
  return Ok(email);
}

/** A sign-in code: six digits. */
function parseCode(value: unknown): Result<string, ParseError> {
  return typeof value === "string" && /^\d{6}$/.test(value.trim())
    ? Ok(value.trim())
    : Err({ kind: "invalid", label: "sign-in code: codes are six digits" });
}

const sha256 = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toHex();

/** A uniformly random six-digit code. */
function randomCode(): string {
  // Rejecting values at or above the largest multiple of a million below 2^32 keeps every code equally likely.
  const limit = 2 ** 32 - (2 ** 32 % 1_000_000);
  for (;;) {
    for (const value of crypto.getRandomValues(new Uint32Array(1)))
      if (value < limit) return String(value % 1_000_000).padStart(6, "0");
  }
}

/** How many code requests an email or IP has made in the window, and when the oldest was. */
type RequestCount = { count: number; oldest: number | null };

/**
 * How long a rate-limited requester waits: until the oldest request towards
 * the limit it reached leaves the window. 0 when it has reached neither, as
 * when a request expired since the batch that refused it, freeing a slot.
 */
function retryAfterMs(byEmail: RequestCount, byIP: RequestCount, nowMs: number): number {
  if (byEmail.count >= CODES_PER_EMAIL && byEmail.oldest !== null)
    return byEmail.oldest + RATE_WINDOW_MS - nowMs;
  if (byIP.count >= CODES_PER_IP && byIP.oldest !== null)
    return byIP.oldest + RATE_WINDOW_MS - nowMs;
  return 0;
}

/** Statement `index`'s result in a batch. Each batch returns one per statement, so a missing one is a bug. */
function batchResult<T>(results: D1Result<T>[], index: number, statement: string): D1Result<T> {
  const result = results[index];
  if (!result) throw new Error(`The batch returned no result for ${statement}`);
  return result;
}

/** The row a statement that always returns one returned, as statement `index` of a batch. */
function batchRow<T>(results: D1Result<T>[], index: number, statement: string): T {
  const row = batchResult(results, index, statement).results[0];
  if (!row) throw new Error(`${statement} returned no row`);
  return row;
}

// ?1 is the session token's hash, ?2 the time, ?3 the app. An account with no space in the app,
// as after a new key, is not found until `me` makes it one: its routes answer 401, and the client
// asks `me` again.
const ACCOUNT_FOR_SESSION = `
  SELECT users.id, users.email, spaces.space_id FROM sessions
  JOIN users ON users.id = sessions.user_id
  JOIN spaces ON spaces.user_id = users.id AND spaces.app_id = ?3
  WHERE token_hash = ?1 AND expires_at_ms > ?2`;

// The space ID was made by `newSpaceID` when the row was written.
type UserRow = { id: string; email: string; space_id: SpaceID };
const toAccount = (row: UserRow): User => ({
  userID: row.id,
  email: row.email,
  spaceID: row.space_id,
});

/** The account store on a D1 database. */
export function createAuth({
  db,
  sendEmail,
  appID,
  appName,
  deleteSpace,
  codeRequestLimits = "enforced",
  nowMs = Date.now,
}: AuthOptions): Auth {
  /** Records a request and stores its code in one batch, unless this email or IP has reached its limit. */
  async function admitRequest(
    email: string,
    ip: string,
    codeHash: string,
    now: number,
  ): Promise<CodeRequest> {
    const requested = await db.batch([
      db.prepare("DELETE FROM code_requests WHERE requested_at_ms <= ?").bind(now - RATE_WINDOW_MS),
      // Every remaining request is inside the window, so the limits only count rows.
      codeRequestLimits === "off"
        ? db
            .prepare("INSERT INTO code_requests (email, ip, requested_at_ms) VALUES (?1, ?2, ?3)")
            .bind(email, ip, now)
        : db
            .prepare(`
        INSERT INTO code_requests (email, ip, requested_at_ms) SELECT ?1, ?2, ?3
        WHERE (SELECT count(*) FROM code_requests WHERE email = ?1) < ?4 AND (SELECT count(*) FROM code_requests WHERE ip = ?2) < ?5
      `)
            .bind(email, ip, now, CODES_PER_EMAIL, CODES_PER_IP),
      // changes() is the request insert's, the previous statement in this batch.
      db
        .prepare(`
        INSERT OR REPLACE INTO sign_in_codes (email, code_hash, expires_at_ms, attempts_left) SELECT ?, ?, ?, ? WHERE changes() = 1
      `)
        .bind(email, codeHash, now + CODE_LIFETIME_MS, CODE_ATTEMPTS),
    ]);
    if (batchResult(requested, 1, "the request insert").meta.changes === 1) return { kind: "sent" };
    const counts = await db.batch<RequestCount>([
      db
        .prepare(
          "SELECT count(*) AS count, min(requested_at_ms) AS oldest FROM code_requests WHERE email = ?",
        )
        .bind(email),
      db
        .prepare(
          "SELECT count(*) AS count, min(requested_at_ms) AS oldest FROM code_requests WHERE ip = ?",
        )
        .bind(ip),
    ]);
    const byEmail = batchRow(counts, 0, "the email's request count");
    const byIP = batchRow(counts, 1, "the IP's request count");
    return { kind: "rate-limited", retryAfterMs: retryAfterMs(byEmail, byIP, now) };
  }

  async function requestCode(
    emailInput: unknown,
    requesterIP: string,
  ): Promise<Result<CodeRequest, ParseError>> {
    const parsed = parseEmail(emailInput);
    if (!parsed.ok) return parsed;
    const email = parsed.value;
    const code = randomCode();
    const request = await admitRequest(
      email,
      requesterIP,
      await sha256(`${email}:${code}`),
      nowMs(),
    );
    if (request.kind !== "sent") return Ok(request);
    await sendEmail({
      to: email,
      subject: `${code} is your ${appName} sign-in code`,
      text: `Your sign-in code is ${code}. It expires in ${CODE_LIFETIME_MS / 60_000} minutes.\n\nIf you did not ask to sign in, you can ignore this email.`,
    });
    return Ok(request);
  }

  async function verifyCode(
    emailInput: unknown,
    codeInput: unknown,
  ): Promise<Result<CodeCheck, ParseError>> {
    const parsedEmail = parseEmail(emailInput);
    if (!parsedEmail.ok) return parsedEmail;
    const parsedCode = parseCode(codeInput);
    if (!parsedCode.ok) return parsedCode;
    const [email, code] = [parsedEmail.value, parsedCode.value];
    const now = nowMs();
    // One batch spends an attempt and checks the code, so concurrent guesses share CODE_ATTEMPTS
    // and ATTEMPTS_PER_EMAIL. Recording the attempt comes first, so its insert is what admits the guess.
    // Deleting the matching code is what spends it, so two requests cannot both use it.
    // Comparing hashes, not codes: timing can reveal at most how much of a hash matches, which says nothing about the code.
    const attempt = await db.batch<{ email: string }>([
      db
        .prepare("DELETE FROM sign_in_attempts WHERE attempted_at_ms <= ?")
        .bind(now - ATTEMPT_WINDOW_MS),
      db
        .prepare(`
        INSERT INTO sign_in_attempts (email, attempted_at_ms) SELECT ?1, ?2
        WHERE (SELECT count(*) FROM sign_in_attempts WHERE email = ?1) < ?3
          AND EXISTS (SELECT 1 FROM sign_in_codes WHERE email = ?1 AND attempts_left > 0 AND expires_at_ms > ?2)
      `)
        .bind(email, now, ATTEMPTS_PER_EMAIL),
      // changes() is the previous statement's in this batch: the attempt's insert, then its update.
      db
        .prepare(
          "UPDATE sign_in_codes SET attempts_left = attempts_left - 1 WHERE email = ? AND changes() = 1",
        )
        .bind(email),
      db
        .prepare(
          "DELETE FROM sign_in_codes WHERE email = ? AND code_hash = ? AND changes() = 1 RETURNING email",
        )
        .bind(email, await sha256(`${email}:${code}`)),
      db
        .prepare(
          "DELETE FROM sign_in_codes WHERE email = ? AND (attempts_left <= 0 OR expires_at_ms <= ?)",
        )
        .bind(email, now),
    ]);
    const spent = batchResult(attempt, 3, "the code check");
    if (spent.results.length === 0) return Ok({ kind: "invalid" });

    const sessionToken = crypto
      .getRandomValues(new Uint8Array(32))
      .toBase64({ alphabet: "base64url", omitPadding: true });
    const expiresAtMs = now + SESSION_LIFETIME_MS;
    const results = await db.batch<UserRow>([
      db
        .prepare(
          "INSERT INTO users (id, email, created_at_ms) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING",
        )
        .bind(crypto.randomUUID(), email, now),
      // The account's space in this app, made on its first sign-in here.
      db
        .prepare(
          "INSERT INTO spaces (user_id, app_id, space_id) SELECT id, ?, ? FROM users WHERE email = ? ON CONFLICT DO NOTHING",
        )
        .bind(appID, newSpaceID(), email),
      db
        .prepare(
          "DELETE FROM sessions WHERE expires_at_ms <= ? AND user_id = (SELECT id FROM users WHERE email = ?)",
        )
        .bind(now, email),
      db
        .prepare(
          "INSERT INTO sessions (token_hash, user_id, expires_at_ms) SELECT ?, id, ? FROM users WHERE email = ?",
        )
        .bind(await sha256(sessionToken), expiresAtMs, email),
      db
        .prepare(
          "SELECT users.id, users.email, spaces.space_id FROM users JOIN spaces ON spaces.user_id = users.id AND spaces.app_id = ? WHERE users.email = ?",
        )
        .bind(appID, email),
    ]);
    const user = batchRow(results, 4, "the user lookup");
    return Ok({ kind: "signed-in", account: toAccount(user), sessionToken, expiresAtMs });
  }

  async function accountForSession(sessionToken: string | null): Promise<User | undefined> {
    if (!sessionToken) return undefined;
    const user = await db
      .prepare(ACCOUNT_FOR_SESSION)
      .bind(await sha256(sessionToken), nowMs(), appID)
      .first<UserRow>();
    return user ? toAccount(user) : undefined;
  }

  async function renewSession(sessionToken: string | null) {
    if (!sessionToken) return undefined;
    const now = nowMs();
    const expiresAtMs = now + SESSION_LIFETIME_MS;
    const tokenHash = await sha256(sessionToken);
    // One round trip: the lookup runs after the update and the space, in the same batch.
    const results = await db.batch<UserRow>([
      db
        .prepare(
          "UPDATE sessions SET expires_at_ms = ?1 WHERE token_hash = ?2 AND expires_at_ms > ?3 AND expires_at_ms <= ?4",
        )
        .bind(expiresAtMs, tokenHash, now, expiresAtMs - SESSION_RENEWAL_INTERVAL_MS),
      // An account that signed in has a space in this app, unless a new key removed it.
      db
        .prepare(`
        INSERT INTO spaces (user_id, app_id, space_id)
        SELECT user_id, ?1, ?2 FROM sessions WHERE token_hash = ?3 AND expires_at_ms > ?4
        ON CONFLICT DO NOTHING
      `)
        .bind(appID, newSpaceID(), tokenHash, now),
      db.prepare(ACCOUNT_FOR_SESSION).bind(tokenHash, now, appID),
    ]);
    const user = batchResult(results, 2, "the session lookup").results[0];
    if (!user) return undefined;
    const renewed = batchResult(results, 0, "the session renewal").meta.changes === 1;
    return { account: toAccount(user), renewedUntilMs: renewed ? expiresAtMs : undefined };
  }

  async function signOut(sessionToken: string | null) {
    if (sessionToken)
      await db
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await sha256(sessionToken))
        .run();
  }

  async function deleteAccount(sessionToken: string | null): Promise<AccountDeletion> {
    if (!sessionToken) return { kind: "signed-out" };
    // Not `accountForSession`, which needs a space in this app: an account a new key left without
    // one can still be deleted.
    const session = await db
      .prepare("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at_ms > ?")
      .bind(await sha256(sessionToken), nowMs())
      .first<{ user_id: string }>();
    if (!session) return { kind: "signed-out" };
    const userID = session.user_id;
    // One batch, so no device is left signed in to half an account. The user's row goes last:
    // the rows before it refer to it. Rate-limit rows stay, and expire on their own, so deleting
    // an account does not reset its email's limits.
    const results = await db.batch<{ space_id: SpaceID }>([
      db.prepare("DELETE FROM spaces WHERE user_id = ? RETURNING space_id").bind(userID),
      db.prepare("DELETE FROM account_keys WHERE user_id = ?").bind(userID),
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userID),
      db
        .prepare("DELETE FROM sign_in_codes WHERE email = (SELECT email FROM users WHERE id = ?)")
        .bind(userID),
      db.prepare("DELETE FROM users WHERE id = ?").bind(userID),
    ]);
    // After the batch: no new session check can pass for these spaces. A push already past its
    // check may still land after this, leaving records nothing names. The account is gone by
    // now, so a failure cannot be retried by the user and must not fail the request. Whatever
    // either leaves is encrypted with a key whose bundle was just deleted.
    for (const { space_id: spaceID } of batchResult(results, 0, "the spaces' deletion").results) {
      try {
        await deleteSpace(spaceID);
      } catch (error) {
        console.error(`Could not delete the space ${spaceID} of a deleted account`, error);
      }
    }
    return { kind: "deleted" };
  }

  return { requestCode, verifyCode, accountForSession, renewSession, signOut, deleteAccount };
}

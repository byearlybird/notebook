import { Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import type { EmailSender } from "./email";

// Who a request is from, and nothing about what they own: that is `accounts.ts`, which knows a user
// only by the ID given here.

// Codes and session tokens are stored only as hashes. D1 has no interactive transactions, so each
// step that must be atomic is one statement or one batch, and conditions live in SQL rather than in
// reads followed by writes.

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
/** `userID` never changes, and is all the rest of the server knows a user by. */
export type Identity = { readonly userID: string; readonly email: string };

/** `setCookie` is a `Set-Cookie` header's value, for the response to carry as it is. */
export type CodeCheck =
  | { readonly kind: "signed-in"; readonly identity: Identity; readonly setCookie: string }
  | { readonly kind: "invalid" };

export type CodeRequestLimits = "enforced" | "off";

export type Identities = {
  requestCode(email: unknown, requesterIP: string): Promise<Result<CodeRequest, ParseError>>;
  verifyCode(
    request: Request,
    email: unknown,
    code: unknown,
  ): Promise<Result<CodeCheck, ParseError>>;
  identify(request: Request): Promise<Identity | undefined>;
  /** `setCookie` is undefined when the session was left as it was. */
  renewSession(
    request: Request,
  ): Promise<{ identity: Identity; setCookie: string | undefined } | undefined>;
  /** Resolves with the `Set-Cookie` value that clears the session on the device. */
  signOut(request: Request): Promise<string>;
  /**
   * Ends the user's sessions on every device, and resolves with the `Set-Cookie` value that
   * clears this one.
   */
  endSessions(request: Request, userID: string): Promise<string>;
  /** Rejects while anything still refers to the user, so what the account owns is deleted first. */
  deleteUser(userID: string): Promise<void>;
};

type IdentityOptions = {
  db: D1Database;
  sendEmail: EmailSender;
  appName: string;
  codeRequestLimits?: CodeRequestLimits;
  nowMs?: () => number;
};

const SESSION_COOKIE = "session";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function sessionToken(request: Request): string | null {
  for (const pair of request.headers.get("cookie")?.split(";") ?? []) {
    const [name, ...value] = pair.trim().split("=");
    if (name === SESSION_COOKIE) return value.join("=") || null;
  }
  return null;
}

/**
 * The session cookie: scripts cannot read it, and SameSite=Lax keeps it off
 * other sites' requests. It is Secure except on loopback hosts, because Safari
 * drops Secure cookies over plain HTTP, even on localhost.
 */
function sessionCookie(request: Request, token: string, expires: Date): string {
  const secure = LOOPBACK_HOSTS.has(new URL(request.url).hostname) ? "" : "; Secure";
  return `${SESSION_COOKIE}=${token}; Path=/; Expires=${expires.toUTCString()}; HttpOnly; SameSite=Lax${secure}`;
}

function parseEmail(value: unknown): Result<string, ParseError> {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return Err({ kind: "invalid", label: "email address" });
  return Ok(email);
}

function parseCode(value: unknown): Result<string, ParseError> {
  return typeof value === "string" && /^\d{6}$/.test(value.trim())
    ? Ok(value.trim())
    : Err({ kind: "invalid", label: "sign-in code: codes are six digits" });
}

const sha256 = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toHex();

function randomCode(): string {
  // Rejecting values at or above the largest multiple of a million below 2^32 keeps every code equally likely.
  const limit = 2 ** 32 - (2 ** 32 % 1_000_000);
  for (;;) {
    for (const value of crypto.getRandomValues(new Uint32Array(1)))
      if (value < limit) return String(value % 1_000_000).padStart(6, "0");
  }
}

type RequestCount = { count: number; oldest: number | null };

/**
 * 0 when neither limit is reached, as when a request expired since the batch that refused it,
 * freeing a slot.
 */
function retryAfterMs(byEmail: RequestCount, byIP: RequestCount, nowMs: number): number {
  if (byEmail.count >= CODES_PER_EMAIL && byEmail.oldest !== null)
    return byEmail.oldest + RATE_WINDOW_MS - nowMs;
  if (byIP.count >= CODES_PER_IP && byIP.oldest !== null)
    return byIP.oldest + RATE_WINDOW_MS - nowMs;
  return 0;
}

function batchResult<T>(results: D1Result<T>[], index: number, statement: string): D1Result<T> {
  const result = results[index];
  if (!result) throw new Error(`The batch returned no result for ${statement}`);
  return result;
}

function batchRow<T>(results: D1Result<T>[], index: number, statement: string): T {
  const row = batchResult(results, index, statement).results[0];
  if (!row) throw new Error(`${statement} returned no row`);
  return row;
}

// ?1 is the session token's hash, ?2 the time.
const USER_FOR_SESSION = `
  SELECT users.id, users.email FROM sessions
  JOIN users ON users.id = sessions.user_id
  WHERE token_hash = ?1 AND expires_at_ms > ?2`;

// The user who signs in with a code sent to the address bound.
const EMAIL_USER_ID = "SELECT user_id FROM identities WHERE provider = 'email' AND subject = ?";

type UserRow = { id: string; email: string };
const toIdentity = (row: UserRow): Identity => ({ userID: row.id, email: row.email });

export function createIdentities({
  db,
  sendEmail,
  appName,
  codeRequestLimits = "enforced",
  nowMs = Date.now,
}: IdentityOptions): Identities {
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
    request: Request,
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

    const token = crypto
      .getRandomValues(new Uint8Array(32))
      .toBase64({ alphabet: "base64url", omitPadding: true });
    const expiresAtMs = now + SESSION_LIFETIME_MS;
    const results = await db.batch<UserRow>([
      // The first sign-in makes the user. ?1 is the address, which the `email` provider knows a
      // user by. A user from before identities were kept, or made by a Worker from then, has a row
      // but no identity: its insert is skipped, and the next statement gives it one.
      db
        .prepare(`
        INSERT INTO users (id, email, created_at_ms) SELECT ?2, ?1, ?3
        WHERE NOT EXISTS (SELECT 1 FROM identities WHERE provider = 'email' AND subject = ?1)
        ON CONFLICT (email) DO NOTHING
      `)
        .bind(email, crypto.randomUUID(), now),
      db
        .prepare(`
        INSERT INTO identities (provider, subject, user_id)
        SELECT 'email', email, id FROM users WHERE email = ?
        ON CONFLICT DO NOTHING
      `)
        .bind(email),
      db
        .prepare(`DELETE FROM sessions WHERE expires_at_ms <= ? AND user_id = (${EMAIL_USER_ID})`)
        .bind(now, email),
      db
        .prepare(
          `INSERT INTO sessions (token_hash, user_id, expires_at_ms) SELECT ?, (${EMAIL_USER_ID}), ?`,
        )
        .bind(await sha256(token), email, expiresAtMs),
      db.prepare(`SELECT id, email FROM users WHERE id = (${EMAIL_USER_ID})`).bind(email),
    ]);
    const user = batchRow(results, 4, "the user lookup");
    return Ok({
      kind: "signed-in",
      identity: toIdentity(user),
      setCookie: sessionCookie(request, token, new Date(expiresAtMs)),
    });
  }

  async function identify(request: Request): Promise<Identity | undefined> {
    const token = sessionToken(request);
    if (!token) return undefined;
    const user = await db
      .prepare(USER_FOR_SESSION)
      .bind(await sha256(token), nowMs())
      .first<UserRow>();
    return user ? toIdentity(user) : undefined;
  }

  async function renewSession(request: Request) {
    const token = sessionToken(request);
    if (!token) return undefined;
    const now = nowMs();
    const expiresAtMs = now + SESSION_LIFETIME_MS;
    const tokenHash = await sha256(token);
    const results = await db.batch<UserRow>([
      db
        .prepare(
          "UPDATE sessions SET expires_at_ms = ?1 WHERE token_hash = ?2 AND expires_at_ms > ?3 AND expires_at_ms <= ?4",
        )
        .bind(expiresAtMs, tokenHash, now, expiresAtMs - SESSION_RENEWAL_INTERVAL_MS),
      db.prepare(USER_FOR_SESSION).bind(tokenHash, now),
    ]);
    const user = batchResult(results, 1, "the session lookup").results[0];
    if (!user) return undefined;
    const renewed = batchResult(results, 0, "the session renewal").meta.changes === 1;
    return {
      identity: toIdentity(user),
      setCookie: renewed ? sessionCookie(request, token, new Date(expiresAtMs)) : undefined,
    };
  }

  async function signOut(request: Request) {
    const token = sessionToken(request);
    if (token)
      await db
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await sha256(token))
        .run();
    return sessionCookie(request, "", new Date(0));
  }

  async function endSessions(request: Request, userID: string) {
    await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userID).run();
    return sessionCookie(request, "", new Date(0));
  }

  async function deleteUser(userID: string) {
    // The user's row goes last: the rows before it refer to it. Rate-limit rows stay, and expire
    // on their own, so deleting a user does not reset its email's limits.
    await db.batch([
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userID),
      db.prepare("DELETE FROM identities WHERE user_id = ?").bind(userID),
      db
        .prepare("DELETE FROM sign_in_codes WHERE email = (SELECT email FROM users WHERE id = ?)")
        .bind(userID),
      db.prepare("DELETE FROM users WHERE id = ?").bind(userID),
    ]);
  }

  return {
    requestCode,
    verifyCode,
    identify,
    renewSession,
    signOut,
    endSessions,
    deleteUser,
  };
}

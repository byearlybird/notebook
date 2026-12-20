import { oc } from "@orpc/contract";
import { IDSchema } from "@studio/utils";
import * as z from "zod/mini";
import { DatabaseIDSchema, KeyIDSchema } from "./ids";

/**
 * Every path below is under this one. An installed page can run an old client for a while, so a
 * change here has to keep answering what that client sends.
 */
export const API_PATH = "/api/";

export const UserSchema = z.object({
  userID: z.string().check(z.minLength(1)),
  email: z.string().check(z.minLength(1)),
  spaceID: IDSchema,
});
export type User = z.infer<typeof UserSchema>;

export const EmailSchema = z.string("Invalid email address").check(
  z.trim(),
  z.toLowerCase(),
  // Aborts, as the pattern takes quadratic time on a long enough string.
  z.maxLength(254, { abort: true }),
  z.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
);

const CodeSchema = z
  .string("Invalid sign-in code: codes are six digits")
  .check(z.trim(), z.regex(/^\d{6}$/));

/** Real ones are a few hundred bytes. */
const MAX_BUNDLE_BYTES = 4096;

/**
 * Checks only what the server relies on: the key ID it compares, and a bounded size. The rest is
 * the client's, and is kept as it was sent.
 */
const KeyBundleSchema = z
  .looseObject({ keyID: KeyIDSchema })
  .check(
    z.refine(
      (bundle) => new TextEncoder().encode(JSON.stringify(bundle)).byteLength <= MAX_BUNDLE_BYTES,
      `A key bundle can be at most ${MAX_BUNDLE_BYTES} bytes`,
    ),
  );
export type KeyBundle = z.infer<typeof KeyBundleSchema>;

/**
 * 90% of Gemma 4's 256,000-token context on Workers AI, at a cautious 3 characters a token; the
 * rest is room for the prompt and the reply. It also bounds what one anonymous request can cost:
 * about $0.02.
 */
export const MAX_RECAP_CHARS = 690_000;

export const RecapReplySchema = z.object({ summary: z.string().check(z.trim(), z.minLength(1)) });
export type RecapReply = z.infer<typeof RecapReplySchema>;

const SignedInSchema = z.object({ account: UserSchema });

/** `{}` rather than no body, as installed clients parse these replies as an empty object. */
const DoneSchema = z.object({});

export const contract = {
  /** Null when signed out. */
  me: oc.route({ method: "GET", path: "/me" }).output(z.object({ me: z.nullable(UserSchema) })),
  auth: {
    requestCode: oc
      .route({ method: "POST", path: "/auth/code" })
      .input(z.object({ email: EmailSchema }))
      .output(z.object({ kind: z.literal("sent") })),
    verifyCode: oc
      .route({ method: "POST", path: "/auth/verify" })
      .input(z.object({ email: EmailSchema, code: CodeSchema }))
      .output(SignedInSchema),
    signOut: oc.route({ method: "POST", path: "/auth/sign-out" }).output(DoneSchema),
    deleteAccount: oc.route({ method: "POST", path: "/auth/delete-account" }).output(DoneSchema),
  },
  keys: {
    read: oc
      .route({ method: "GET", path: "/keys" })
      .output(z.object({ bundle: z.nullable(KeyBundleSchema) })),
    /**
     * Refused with `KEY_CONFLICT` unless `replaces` is the account's current key, or null for its
     * first. Answers with the account as saved, since a new key moves it to a new space.
     */
    save: oc
      .route({ method: "POST", path: "/keys" })
      .errors({ KEY_CONFLICT: { status: 409 } })
      .input(
        z.object({
          bundle: KeyBundleSchema,
          replaces: z._default(z.nullable(KeyIDSchema), null),
        }),
      )
      .output(SignedInSchema),
  },
  ai: {
    recap: oc
      .route({ method: "POST", path: "/ai/recap" })
      .input(
        z.object({
          text: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_RECAP_CHARS)),
        }),
      )
      .output(RecapReplySchema),
  },
};

/**
 * Below `API_PATH`, and outside the contract: its body is StarlingDB's own protocol, sent by
 * StarlingDB's worker and answered by the space's Durable Object.
 */
export const SYNC_PATH = "database/sync";

const SyncedDatabaseSchema = z.object({ spaceID: IDSchema, database: DatabaseIDSchema });
export type SyncedDatabase = z.infer<typeof SyncedDatabaseSchema>;

/** A sync names its space and database in the query, as its body is StarlingDB's own. */
export function syncQuery({ spaceID, database }: SyncedDatabase): URLSearchParams {
  return new URLSearchParams({ space: spaceID, database });
}

export function parseSyncQuery(
  query: URLSearchParams,
): z.core.util.SafeParseResult<SyncedDatabase> {
  return SyncedDatabaseSchema.safeParse({
    spaceID: query.get("space"),
    database: query.get("database"),
  });
}

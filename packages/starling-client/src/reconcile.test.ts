import { expect, test } from "bun:test";
import type { User } from "@studio/contract";
import type { AccountKey, KeyBundle } from "./account-key";
import type { Binding } from "./binding";
import { reconcile } from "./reconcile";
import type { Server } from "./reconcile";

// Every decision the session makes, as a table. Keys and bundles are matched by ID alone.

const ada: User = { userID: "ada", email: "ada@example.com", spaceID: "space-2" };
const grace: User = { userID: "grace", email: "grace@example.com", spaceID: "space-g" };
const key = (keyID: string) => ({ keyID, secret: {} }) as AccountKey;
const bundle = (keyID: string) => ({ keyID }) as KeyBundle;
const bound = (binding: Partial<Binding> = {}): Binding => ({
  account: ada,
  key: key("k2"),
  spaceID: "space-2",
  ...binding,
});
const unknown: Server = { kind: "unknown" };
const signedOut: Server = { kind: "signed-out" };
const asAda = (b: KeyBundle | null | "unreachable" = bundle("k2")): Server => ({
  kind: "signed-in",
  account: ada,
  bundle: b,
});

type Row = [string, Binding | null | undefined, Server, ReturnType<typeof expected>];
const expected = (session: string, sync: string | null = null, data = "keep") => ({
  session,
  sync,
  data,
});

const rows: Row[] = [
  ["storage not read yet", undefined, asAda(), expected("starting")],
  ["fresh device, server not answered", null, unknown, expected("starting")],
  [
    "bound with a key, server not answered",
    bound(),
    unknown,
    expected("unconfirmed ready", "space-2"),
  ],
  [
    "bound, never synced, server not answered",
    bound({ spaceID: null }),
    unknown,
    expected("unconfirmed ready", "space-2"),
  ],
  [
    "bound to another space, server not answered",
    bound({ spaceID: "space-1" }),
    unknown,
    expected("unconfirmed ready"),
  ],
  ["bound without a key, server not answered", bound({ key: null }), unknown, expected("starting")],
  ["never signed in", null, signedOut, expected("signed-out")],
  ["session ended, data not yet checked", bound(), signedOut, expected("starting")],
  [
    "another account signed in",
    bound(),
    { kind: "signed-in", account: grace, bundle: null },
    expected("starting", null, "wipe"),
  ],
  ["no passphrase yet", bound({ key: null }), asAda(null), expected("needs-passphrase")],
  ["key matches", bound(), asAda(), expected("ready", "space-2")],
  ["no key on this device", bound({ key: null }), asAda(), expected("locked")],
  ["key reset elsewhere", bound({ key: key("k1") }), asAda(), expected("locked, reset elsewhere")],
  [
    "unlocked after a reset elsewhere",
    bound({ spaceID: "space-1" }),
    asAda(),
    expected("ready", null, "clear"),
  ],
  [
    "key unread, data in the account's space",
    bound(),
    asAda("unreachable"),
    expected("ready", "space-2"),
  ],
  [
    "key unread, data in another space",
    bound({ spaceID: "space-1" }),
    asAda("unreachable"),
    expected("ready"),
  ],
  [
    "key unread, none on this device",
    bound({ key: null }),
    asAda("unreachable"),
    expected("unavailable"),
  ],
];

test.each(rows)("%s", (_, binding, server, want) => {
  const verdict = reconcile(binding, server, undefined);
  const { session } = verdict;
  let shown: string = session.kind;
  if (session.kind === "signed-in") {
    const { encryption } = session;
    shown = encryption.kind;
    if (encryption.kind === "locked" && encryption.resetElsewhere) shown += ", reset elsewhere";
    if (!session.confirmed) shown = `unconfirmed ${shown}`;
  }
  expect({
    session: shown,
    sync: verdict.sync?.spaceID ?? null,
    data: verdict.data,
  }).toEqual<unknown>(want);
});

test("an ended session's data leaves, as on signing out, unless it holds unsynced changes", () => {
  expect(reconcile(bound(), signedOut, true)).toMatchObject({
    session: { kind: "ended", account: ada },
    data: "keep",
  });
  expect(reconcile(bound(), signedOut, false)).toMatchObject({
    session: { kind: "starting" },
    data: "wipe",
  });
});

import { spaceID } from "@byearlybird/starling-protocol/test-utils";
import { generateSecret, importSecret } from "@starlingdb/core";
import { createClientInMemory } from "@starlingdb/worker/memory";
import { accountData, dataFile, LOCAL } from "@studio/app/account-data";
import type { DataTarget } from "@studio/app/account-data";
import { expect, test } from "vite-plus/test";
import { databases, joining } from "../src/db";
import type { NotebookHandle } from "../src/db";
import { dayKey } from "./testing";

// The file logic is `accountData`'s, tested in Plates. This is the notebook's part of it, run
// through the database's client as the page runs it.

test("what a device wrote signed out joins the account on signing in, and syncs from there", async () => {
  const client = createClientInMemory(databases, {
    device: "test",
    open: {
      notebook: (target: DataTarget) => ({
        file: dataFile("notebook", target),
        secret: target.kind === "account-syncing" ? target.secret : undefined,
      }),
    },
  });
  const items = new Map<string, string>();
  const data = accountData<NotebookHandle>({
    name: "notebook",
    open: (target) => client.open("notebook", target),
    isEmpty: joining.isEmpty,
    copy: joining.copy,
    storage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
      removeItem: (key) => void items.delete(key),
    },
    reload: () => {},
    onSessionRefused: () => () => {},
  });
  const local = client.open("notebook", LOCAL);
  await local.mutate.createEntry({
    date: new Date(2026, 8, 1),
    content: { kind: "task", text: "milk", status: "incomplete" },
    parentId: null,
  });
  await local.mutate.addHabit({ name: "Read", icon: "book" });
  const span = { first: dayKey("2026-09-01"), last: dayKey("2026-09-01") };
  const written = await local.query.homeRows(span);
  expect(await data.session.hasPendingChanges()).toBe(true);

  await data.start(await importSecret(generateSecret()), spaceID("ada"));

  const account = client.open("notebook", data.target!);
  // As they were written, IDs too: the device's own records, not a file from elsewhere.
  expect(await account.query.homeRows(span)).toEqual(written);
  expect(await account.query.habits()).toMatchObject([{ name: "Read" }]);
  expect(await client.open("notebook", LOCAL).query.isEmpty()).toBe(true);
});

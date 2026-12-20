import { spaceID as space } from "@byearlybird/starling-protocol/test-utils";
import { generateSecret, importSecret } from "@starlingdb/core";
import { defineDatabase } from "@starlingdb/worker";
import { createClientInMemory } from "@starlingdb/worker/memory";
import { expect, test, vi } from "vite-plus/test";
import { accountData, dataFile, LOCAL } from "./account-data";
import type { DataTarget } from "./account-data";
import { SpaceMismatchError } from "./session";

// Run against StarlingDB itself, in memory, since which file holds what is the point.
const Plates = defineDatabase<{ meals: { name: string } }>()({
  queries: {
    meals: (tx) => tx.query("meals").map(({ id, values }) => ({ id, name: values.name })),
  },
  mutators: {
    add: (tx, name: string) => tx.insert("meals", crypto.randomUUID(), { name }),
    addMissing: (tx, meals: readonly { id: string; name: string }[]) => {
      for (const { id, name } of meals) {
        if (tx.state("meals", id).kind === "absent") tx.insert("meals", id, { name });
      }
    },
  },
});
const databases = { plates: Plates };

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function device(storage = memoryStorage()) {
  const client = createClientInMemory(databases, {
    device: crypto.randomUUID(),
    open: {
      plates: (target: DataTarget) => ({
        file: dataFile("plates", target),
        secret: target.kind === "account-syncing" ? target.secret : undefined,
      }),
    },
  });
  const reload = vi.fn();
  const data = accountData({
    name: "plates",
    open: (target) => client.open("plates", target),
    isEmpty: async (db) => (await db.query.meals()).length === 0,
    copy: async (from, to) => to.mutate.addMissing(await from.query.meals()),
    storage,
    reload,
    onSessionRefused: () => () => {},
  });
  const meals = async (target: DataTarget) => {
    const db = client.open("plates", target);
    try {
      return (await db.query.meals()).map((meal) => meal.name);
    } finally {
      await db.close();
    }
  };
  const add = async (target: DataTarget, name: string) => {
    const db = client.open("plates", target);
    await db.mutate.add(name);
    await db.close();
  };
  return { data, storage, reload, meals, add };
}

const secret = () => importSecret(generateSecret());

test("what a device made signed out joins the account on signing in", async () => {
  const { data, storage, meals, add } = device();
  expect(data.target).toEqual(LOCAL);
  await add(LOCAL, "Apple");

  await data.start(await secret(), space("ada"));

  expect(data.target).toMatchObject({ kind: "account-syncing", spaceID: "ada" });
  expect(await meals(data.target!)).toEqual(["Apple"]);
  expect(await meals(LOCAL)).toEqual([]);
  expect(storage.getItem("plates:space")).toBe("ada");
});

test("a device waits for the session before showing an account's file", async () => {
  const key = await secret();
  const first = device();
  await first.data.start(key, space("ada"));

  const syncing = device(first.storage);
  expect(syncing.data.target).toBeUndefined();
  await syncing.data.start(key, space("ada"));
  expect(syncing.data.target).toMatchObject({ kind: "account-syncing", secret: key });

  const ended = device(first.storage);
  ended.data.settle();
  expect(ended.data.target).toEqual({ kind: "account-unsynced", spaceID: "ada" });
  await ended.data.start(key, space("ada"));
  expect(ended.reload).toHaveBeenCalledOnce();
});

test("a file never syncs with another space than its own", async () => {
  const { data } = device();
  await data.start(await secret(), space("ada"));

  await expect(data.start(await secret(), space("grace"))).rejects.toThrow(SpaceMismatchError);
});

test("deleting removes the account's meals and forgets its space", async () => {
  const { data, storage, meals, add } = device();
  await data.start(await secret(), space("ada"));
  const account = data.target!;
  await add(account, "Salmon");

  await data.session.delete();

  expect(storage.getItem("plates:space")).toBeNull();
  expect(await meals(account)).toEqual([]);
});

test("meals that have never synced are changes the server lacks", async () => {
  const { data, add } = device();
  expect(await data.session.hasPendingChanges()).toBe(false);
  await add(LOCAL, "Apple");
  expect(await data.session.hasPendingChanges()).toBe(true);
});

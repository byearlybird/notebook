import { memory, open, sync as syncDb } from "@byearlybird/starling-db";
import type { NotAsync, SharedDb, Tx } from "@byearlybird/starling-db";
import { defineDatabase } from "@byearlybird/starling-client/worker";
import { beforeEach, expect, test } from "bun:test";
import { databases } from "../src/db";
import { encryptedDatabase, setFieldKey } from "../src/libs/encryption";

type Diary = { pages: { day: string; text: string; tags: string[] } };
const page = { day: "2026-09-01", text: "met Grace", tags: ["work"] };

const { queries, mutators } = encryptedDatabase(
  defineDatabase<Diary>()({
    queries: {
      read: (tx, id: string) => tx.get("pages", id),
      on: (tx, day: string) => tx.query("pages", { where: { day } }),
    },
    mutators: {
      add: (tx, id: string, values: Diary["pages"]) => tx.insert("pages", id, values),
      edit: (tx, id: string, values: Partial<Diary["pages"]>) => tx.update("pages", id, values),
    },
  }),
  { pages: ["text", "tags"] },
);

const key = (byte: number) => btoa(String.fromCharCode(byte).repeat(32));
const openDiary = (device: string) => open<Diary>(device, { device, adapter: memory() });
async function inTx<R>(db: SharedDb<Diary>, run: (tx: Tx<Diary>) => NotAsync<R>): Promise<R> {
  const { result } = await db.use((held) => ({ result: held.transaction(run) }));
  return result;
}

beforeEach(() => setFieldKey(key(1)));

test("private fields are stored as ciphertext and read back as they were", async () => {
  const db = await openDiary("a");
  await inTx(db, (tx) => mutators.add(tx, "1", page));

  const stored = await db.use((held) => held.get("pages", "1"));
  expect(stored?.day).toBe(page.day);
  expect(JSON.stringify(stored)).not.toMatch(/Grace|work/);

  expect(await inTx(db, (tx) => queries.read(tx, "1"))).toEqual(page);
  expect(await inTx(db, (tx) => queries.on(tx, page.day))).toEqual([{ id: "1", values: page }]);
});

test("devices that edit different fields of a record keep both edits, through a server that reads neither", async () => {
  const [ada, phone, server] = await Promise.all(["a", "b", "server"].map(openDiary));
  const sync = (db: typeof ada) =>
    syncDb(db!, (request) => server!.use((held) => held.answerSync(request)));
  await inTx(ada!, (tx) => mutators.add(tx, "1", page));
  await sync(ada);
  await sync(phone);

  await inTx(ada!, (tx) => mutators.edit(tx, "1", { text: "met Ada" }));
  await inTx(phone!, (tx) => mutators.edit(tx, "1", { tags: ["home"] }));
  await sync(ada);
  await sync(phone);
  await sync(ada);

  const merged = { ...page, text: "met Ada", tags: ["home"] };
  expect(await inTx(ada!, (tx) => queries.read(tx, "1"))).toEqual(merged);
  expect(await inTx(phone!, (tx) => queries.read(tx, "1"))).toEqual(merged);
  const held = new TextDecoder("latin1").decode(await server!.use((db) => db.toBytes()));
  expect(held).toContain(page.day);
  expect(held).not.toMatch(/Grace|met Ada/);
});

test("a value moved to another record or field, or never encrypted, is refused", async () => {
  const db = await openDiary("a");
  await inTx(db, (tx) => mutators.add(tx, "1", page));
  await inTx(db, (tx) => mutators.add(tx, "2", page));
  const { text } = (await db.use((held) => held.get("pages", "1")))!;
  const read = () => inTx(db, (tx) => queries.read(tx, "2"));

  await db.use((held) => held.update("pages", "2", { text }));
  await expect(read()).rejects.toThrow();
  const { tags } = (await db.use((held) => held.get("pages", "2")))!;
  await db.use((held) => held.update("pages", "2", { text: tags as unknown as string }));
  await expect(read()).rejects.toThrow();
  await db.use((held) => held.update("pages", "2", { text: "written by the server" }));
  await expect(read()).rejects.toThrow();
});

test("another account's key opens nothing", async () => {
  const db = await openDiary("a");
  await inTx(db, (tx) => mutators.add(tx, "1", page));
  setFieldKey(key(2));
  await expect(inTx(db, (tx) => queries.read(tx, "1"))).rejects.toThrow();
});

test("an account's calendar password and notebook names are never stored as they are", async () => {
  const notebook = await openDiary("a");
  await inTx(notebook, (tx) =>
    databases.accountNotebook.mutators.addMissing(tx as never, [
      {
        collection: "habits",
        records: [{ id: "h", values: { name: "Meds", icon: "pill", createdAt: "2026-09-01" } }],
      },
      {
        collection: "calendarAccounts",
        records: [
          {
            id: "c",
            values: {
              provider: "icloud",
              username: "ada",
              appPassword: "hunter2",
              addresses: ["ada@example.com"],
              calendars: [],
            },
          },
        ],
      },
    ]),
  );
  const home = await openDiary("a");
  await inTx(home, (tx) => databases.accountHome.mutators.addNotebook(tx as never, "n", "Therapy"));

  const stored = JSON.stringify([
    await notebook.use((held) => held.query("habits" as never)),
    await notebook.use((held) => held.query("calendarAccounts" as never)),
    await home.use((held) => held.query("notebooks" as never)),
  ]);
  expect(stored).not.toMatch(/Meds|pill|icloud|hunter2|ada@example|Therapy/);
});

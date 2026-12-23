import { openInMemory } from "@starlingdb/core";
import { defineDatabase } from "@starlingdb/worker";
import { beforeEach, expect, test } from "vite-plus/test";
import { databases } from "../src/db";
import { encryptedDatabase, setFieldKey } from "../src/libs/encryption";

type Diary = { pages: { day: string; text: string; tags: string[] } };
const page = { day: "2026-09-01", text: "met Grace", tags: ["work"] };

const { queries, mutators } = encryptedDatabase(
  defineDatabase<Diary>()({
    queries: {
      read: (tx, id: string) => tx.get("pages", id),
      state: (tx, id: string) => tx.state("pages", id),
      on: (tx, day: string) => tx.query("pages", { where: { day } }),
    },
    mutators: {
      add: (tx, id: string, values: Diary["pages"]) => tx.insert("pages", id, values),
      edit: (tx, id: string, values: Partial<Diary["pages"]>) => tx.update("pages", id, values),
    },
  }),
  { pages: ["text", "tags"] },
);

const key = (byte: number) => new Uint8Array(32).fill(byte);
const openDiary = (device: string) => openInMemory<Diary>({ device });

beforeEach(() => setFieldKey(key(1)));

test("private fields are stored as ciphertext and read back as they were", async () => {
  const db = await openDiary("a");
  await db.transaction((tx) => mutators.add(tx, "1", page));

  const stored = await db.get("pages", "1");
  expect(stored?.day).toBe(page.day);
  expect(JSON.stringify(stored)).not.toMatch(/Grace|work/);

  expect(await db.transaction((tx) => queries.read(tx, "1"))).toEqual(page);
  expect(await db.transaction((tx) => queries.state(tx, "1"))).toEqual({
    kind: "live",
    values: page,
  });
  expect(await db.transaction((tx) => queries.on(tx, page.day))).toEqual([
    { id: "1", values: page },
  ]);
});

test("devices that edit different fields of a record keep both edits, through a server that reads neither", async () => {
  const [ada, phone, server] = await Promise.all(["a", "b", "server"].map(openDiary));
  const sync = (db: typeof ada) => db!.sync((request) => server!.answerSync(request));
  await ada!.transaction((tx) => mutators.add(tx, "1", page));
  await sync(ada);
  await sync(phone);

  await ada!.transaction((tx) => mutators.edit(tx, "1", { text: "met Ada" }));
  await phone!.transaction((tx) => mutators.edit(tx, "1", { tags: ["home"] }));
  await sync(ada);
  await sync(phone);
  await sync(ada);

  const merged = { ...page, text: "met Ada", tags: ["home"] };
  expect(await ada!.transaction((tx) => queries.read(tx, "1"))).toEqual(merged);
  expect(await phone!.transaction((tx) => queries.read(tx, "1"))).toEqual(merged);
  const held = new TextDecoder("latin1").decode(await server!.toBytes());
  expect(held).toContain(page.day);
  expect(held).not.toMatch(/Grace|met Ada/);
});

test("a value moved to another record or field, or never encrypted, is refused", async () => {
  const db = await openDiary("a");
  await db.transaction((tx) => mutators.add(tx, "1", page));
  await db.transaction((tx) => mutators.add(tx, "2", page));
  const { text } = (await db.get("pages", "1"))!;
  const read = () => db.transaction((tx) => queries.read(tx, "2"));

  await db.update("pages", "2", { text });
  await expect(read()).rejects.toThrow();
  const { tags } = (await db.get("pages", "2"))!;
  await db.update("pages", "2", { text: tags as unknown as string });
  await expect(read()).rejects.toThrow();
  await db.update("pages", "2", { text: "written by the server" });
  await expect(read()).rejects.toThrow();
});

test("another account's key opens nothing", async () => {
  const db = await openDiary("a");
  await db.transaction((tx) => mutators.add(tx, "1", page));
  setFieldKey(key(2));
  await expect(db.transaction((tx) => queries.read(tx, "1"))).rejects.toThrow();
});

test("an account's calendar password and notebook names are never stored as they are", async () => {
  const notebook = await openInMemory({ device: "a" });
  await notebook.transaction((tx) =>
    databases.accountNotebook.mutators.addMissing(tx as never, {
      entries: [],
      habits: [{ id: "h", values: { name: "Meds", icon: "pill", createdAt: "2026-09-01" } }],
      habitCompletions: [],
      recaps: [],
      calendarAccounts: [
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
    }),
  );
  const home = await openInMemory({ device: "a" });
  await home.transaction((tx) =>
    databases.accountHome.mutators.addNotebook(tx as never, "n", "Therapy"),
  );

  const stored = JSON.stringify([
    await notebook.query("habits"),
    await notebook.query("calendarAccounts"),
    await home.query("notebooks"),
  ]);
  expect(stored).not.toMatch(/Meds|pill|icloud|hunter2|ada@example|Therapy/);
});

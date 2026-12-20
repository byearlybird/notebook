import { env } from "cloudflare:workers";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { databaseID, valid } from "@byearlybird/starling-protocol/test-utils";
import type { User } from "@byearlybird/starling-protocol/account";
import { Db, memoryFile } from "@starlingdb/cloudflare";
import type { SyncRequest } from "@starlingdb/cloudflare";
import { expect, test } from "vite-plus/test";
import { DATABASES_PER_SPACE, spaceDatabases } from "./database";
import { databaseRoutes } from "./database-routes";
import { serveRoute } from "../route";

const identityOf = (email: string, run: string): User => ({
  userID: `user:${email}`,
  email,
  spaceID: valid(parseSpaceID(`personal:${run}:${email}`)),
});

const databases = () => spaceDatabases({ objects: env.DATABASES, accounts: env.ACCOUNTS });

function post(
  route: "database/sync",
  user: User | null,
  query: string,
  request?: SyncRequest,
): Promise<Response> {
  const http = new Request(`http://localhost/api/${route}?${query}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request ?? { v: 1 }),
  });
  return serveRoute(databaseRoutes[route], http, async () => ({
    request: http,
    user: async () => user,
    databases: databases(),
  }));
}

function device(user: User, name: string, database = "main") {
  const query = `space=${user.spaceID}&database=${database}`;
  const db = new Db<{ meals: { name: string } }>(memoryFile(), name);
  const sync = () =>
    db.sync(async (request) => {
      const response = await post("database/sync", user, query, request);
      if (!response.ok) throw new Error(`Sync was refused: ${response.status}`);
      return response.json();
    });
  return { db, sync };
}

const names = (db: Db<{ meals: { name: string } }>) =>
  db.query("meals").map((meal) => meal.values.name);

test("an account's devices sync their database through its space's object", async () => {
  const ada = identityOf("ada@example.com", crypto.randomUUID());
  const phone = device(ada, "phone");
  const tablet = device(ada, "tablet");
  phone.db.insert("meals", "m1", { name: "Salmon" });
  tablet.db.insert("meals", "m2", { name: "Apple" });

  await phone.sync();
  await tablet.sync();
  await phone.sync();

  expect(names(phone.db)).toEqual(["Salmon", "Apple"]);
  expect(tablet.db.root()).toBe(phone.db.root());
});

test("a space's databases sync apart from each other", async () => {
  const ada = identityOf("ada@example.com", crypto.randomUUID());
  const first = device(ada, "phone", "first");
  const work = device(ada, "phone", "work");
  const workOnTablet = device(ada, "tablet", "work");
  first.db.insert("meals", "m1", { name: "Salmon" });
  work.db.insert("meals", "m2", { name: "Apple" });

  await first.sync();
  await work.sync();
  await workOnTablet.sync();

  expect(names(workOnTablet.db)).toEqual(["Apple"]);
  expect(names(first.db)).toEqual(["Salmon"]);
});

test("only the signed-in account's own space syncs", async () => {
  const run = crypto.randomUUID();
  const ada = identityOf("ada@example.com", run);
  const grace = identityOf("grace@example.com", run);

  const named = `space=${ada.spaceID}&database=main`;
  expect((await post("database/sync", null, named)).status).toBe(401);
  expect((await post("database/sync", grace, named)).status).toBe(403);
  expect((await post("database/sync", ada, "space=&database=main")).status).toBe(400);
  expect((await post("database/sync", ada, `space=${ada.spaceID}`)).status).toBe(400);
  expect((await post("database/sync", ada, `space=${ada.spaceID}&database=a/b`)).status).toBe(400);
});

test("a space may have only so many databases", async () => {
  const ada = identityOf("ada@example.com", crypto.randomUUID());
  // Written as rows, not synced one by one: each add counts the space's databases, so a thousand
  // of them took most of the test's time limit, and timed out when CI was busy.
  const row = env.ACCOUNTS.prepare(
    "INSERT INTO space_databases (space_id, database_id) VALUES (?, ?)",
  );
  const rows = Array.from({ length: DATABASES_PER_SPACE }, (_, i) =>
    row.bind(ada.spaceID, databaseID(`db-${i}`)),
  );
  await env.ACCOUNTS.batch(rows);

  const refused = await post("database/sync", ada, `space=${ada.spaceID}&database=one-more`);
  const known = await post("database/sync", ada, `space=${ada.spaceID}&database=db-0`);

  expect(refused.status).toBe(409);
  expect(known.status).toBe(200);
});

test("deleting a space deletes every database it has", async () => {
  const ada = identityOf("ada@example.com", crypto.randomUUID());
  const first = device(ada, "phone", "first");
  const work = device(ada, "phone", "work");
  first.db.insert("meals", "m1", { name: "Salmon" });
  work.db.insert("meals", "m2", { name: "Apple" });
  await first.sync();
  await work.sync();

  await databases().deleteSpace(ada.spaceID);

  expect((await post("database/sync", ada, `space=${ada.spaceID}&database=first`)).status).toBe(
    410,
  );
  expect((await post("database/sync", ada, `space=${ada.spaceID}&database=work`)).status).toBe(410);
});

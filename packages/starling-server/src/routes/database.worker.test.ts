import { env } from "cloudflare:workers";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { valid } from "@byearlybird/starling-protocol/test-utils";
import type { User } from "@byearlybird/starling-protocol/account";
import { Db, memoryFile } from "@starlingdb/cloudflare";
import type { SyncRequest } from "@starlingdb/cloudflare";
import { expect, test } from "vite-plus/test";
import { databaseRoutes } from "./database";
import { serveRoute } from "./serve";

// The route over real database objects, with StarlingDB's own `Db` as each device.

const identityOf = (email: string, run: string): User => ({
  userID: `user:${email}`,
  email,
  spaceID: valid(parseSpaceID(`personal:${run}:${email}`)),
});

/** One request of a sync, sent as `user` for the space `spaceID`. */
function send(user: User | null, spaceID: string, request: SyncRequest): Promise<Response> {
  const http = new Request(`http://localhost/api/database/sync?space=${spaceID}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  return serveRoute(databaseRoutes["database/sync"], http, async () => ({
    request: http,
    user: async () => user,
    databases: env.DATABASES,
  }));
}

/** A device of `user`, whose `sync` goes through the route. */
function device(user: User, name: string) {
  const db = new Db<{ meals: { name: string } }>(memoryFile(), name);
  const sync = () =>
    db.sync(async (request) => {
      const response = await send(user, user.spaceID, request);
      if (!response.ok) throw new Error(`Sync was refused: ${response.status}`);
      return response.json();
    });
  return { db, sync };
}

test("an account's devices sync their database through its space's object", async () => {
  const ada = identityOf("ada@example.com", crypto.randomUUID());
  const phone = device(ada, "phone");
  const tablet = device(ada, "tablet");
  phone.db.insert("meals", "m1", { name: "Salmon" });
  tablet.db.insert("meals", "m2", { name: "Apple" });

  await phone.sync();
  await tablet.sync();
  await phone.sync();

  expect(phone.db.query("meals").map((meal) => meal.values.name)).toEqual(["Salmon", "Apple"]);
  expect(tablet.db.root()).toBe(phone.db.root());
});

test("only the signed-in account's own space syncs", async () => {
  const run = crypto.randomUUID();
  const ada = identityOf("ada@example.com", run);
  const grace = identityOf("grace@example.com", run);

  expect((await send(null, ada.spaceID, { v: 1 })).status).toBe(401);
  expect((await send(grace, ada.spaceID, { v: 1 })).status).toBe(403);
  expect((await send(ada, "", { v: 1 })).status).toBe(400);
});

test("a deleted space's database is gone for good", async () => {
  const ada = identityOf("ada@example.com", crypto.randomUUID());
  const phone = device(ada, "phone");
  phone.db.insert("meals", "m1", { name: "Salmon" });
  await phone.sync();

  await env.DATABASES.getByName(ada.spaceID).destroy();

  expect((await send(ada, ada.spaceID, { v: 1 })).status).toBe(410);
});

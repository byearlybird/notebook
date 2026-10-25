import { env } from "cloudflare:workers";
import { PART_BYTES } from "@byearlybird/starling-protocol/files";
import { parseSpaceID } from "@byearlybird/starling-protocol/ids";
import { valid } from "@byearlybird/starling-protocol/test-utils";
import { expect, test } from "vite-plus/test";
import type { User } from "@byearlybird/starling-protocol/account";
import { relayRoute } from "./routes";
import { routeName, serveRoute } from "../routes/serve";
import { deleteSpaceBlobs, filesContext } from "./files";

// The blob routes over the test Worker's bucket and real space objects, with
// users identified by a test header, as in http.worker.test.ts. Clients
// encrypting and uploading through them are covered by the client's database tests.
type TestEnv = typeof env;

function testRelay(files: boolean | { maxBlobBytes?: number; quotaBytes?: number } = true) {
  const run = crypto.randomUUID();
  const identityOf = (email: string): User => ({
    userID: `user:${email}`,
    email,
    spaceID: valid(parseSpaceID(`personal:${run}:${email}`)),
  });
  const filesOptions = files
    ? { bucket: (env: TestEnv) => env.FILES, ...(files === true ? {} : files) }
    : undefined;
  async function request(path: string, init?: RequestInit) {
    // Browsers declare the length of byte bodies; requests made in-process do not.
    const headers = new Headers(init?.headers);
    if (init?.body instanceof Uint8Array)
      headers.set("content-length", String(init.body.byteLength));
    const accepted = new Request(new URL(path, "http://localhost"), { ...init, headers });
    const name = routeName(accepted, "/relay/");
    if (name === undefined) throw new Error(`${path} is not below /relay/`);
    const email = headers.get("x-test-user");
    return serveRoute(relayRoute(name), accepted, async () => ({
      request: accepted,
      user: async () => (email ? identityOf(email) : null),
      spaces: env.SPACES,
      files: filesOptions && filesContext(filesOptions, env),
    }));
  }
  /** Requests as a signed-in user, by email, in their own space unless given another. */
  function as(email: string) {
    const identity = identityOf(email);
    const headers = { "x-test-user": email };
    const url = (
      path: string,
      params: Record<string, string> = {},
      spaceID: string = identity.spaceID,
    ) => `/relay/${path}?${new URLSearchParams({ space: spaceID, ...params })}`;
    return {
      ...identity,
      url,
      send: (
        path: string,
        init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {},
        params?: Record<string, string>,
        spaceID?: string,
      ) =>
        request(url(path, params, spaceID), { ...init, headers: { ...headers, ...init.headers } }),
      json: (method: string, path: string, body: unknown, params?: Record<string, string>) =>
        request(url(path, params), {
          method,
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
    };
  }
  return { request, as };
}

const blobID = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill);

test("a reserved blob uploads in one request and reads back whole or by range", async () => {
  const ada = testRelay().as("ada@example.com");
  const id = blobID();
  const body = Uint8Array.from({ length: 100 }, (_, i) => i);
  // Uploading needs a reservation first.
  expect((await ada.send(`blobs/${id}`, { method: "PUT", body })).status).toBe(409);
  expect(
    await (await ada.json("POST", `blobs/${id}`, { size: 100, multipart: false })).json(),
  ).toEqual({ kind: "reserved" });
  expect((await ada.send(`blobs/${id}`, { method: "PUT", body: bytes(99) })).status).toBe(400);
  expect((await ada.send(`blobs/${id}`, { method: "PUT", body })).status).toBe(200);
  // Reserving again reports it stored, so a retried upload skips it.
  expect(
    await (await ada.json("POST", `blobs/${id}`, { size: 100, multipart: false })).json(),
  ).toEqual({ kind: "complete" });

  const whole = await ada.send(`blobs/${id}`);
  expect(whole.headers.get("content-length")).toBe("100");
  expect(new Uint8Array(await whole.arrayBuffer())).toEqual(body);
  const range = await ada.send(`blobs/${id}`, { headers: { range: "bytes=10-19" } });
  expect(range.status).toBe(206);
  expect(range.headers.get("content-range")).toBe("bytes 10-19/100");
  expect(new Uint8Array(await range.arrayBuffer())).toEqual(body.slice(10, 20));
  const head = await ada.send(`blobs/${id}`, { method: "HEAD" });
  expect([head.status, head.headers.get("content-length")]).toEqual([200, "100"]);

  expect(await (await ada.send("blobs")).json()).toEqual({
    blobs: [{ blobID: id, size: 100, complete: true, createdAt: expect.any(Number) }],
    cursor: null,
    now: expect.any(Number),
  });
  expect((await ada.send(`blobs/${id}`, { method: "DELETE" })).status).toBe(200);
  expect((await ada.send(`blobs/${id}`)).status).toBe(404);
  expect((await ada.send(`blobs/${id}`, { method: "HEAD" })).status).toBe(404);
  expect(await (await ada.send("blobs")).json()).toEqual({
    blobs: [],
    cursor: null,
    now: expect.any(Number),
  });
});

test("large blobs upload in parts, and an upload of another size than reserved is discarded", async () => {
  const ada = testRelay().as("ada@example.com");
  const partSize = PART_BYTES;
  const size = partSize + 10;
  const id = blobID();
  const { uploadID } = await (
    await ada.json("POST", `blobs/${id}`, { size, multipart: true })
  ).json<{ uploadID: string }>();
  expect(uploadID).toEqual(expect.any(String));
  // Reserving again resumes the same upload rather than starting another.
  expect(await (await ada.json("POST", `blobs/${id}`, { size, multipart: true })).json()).toEqual({
    kind: "multipart",
    uploadID,
  });
  // A reservation bounds its parts: their number, and each one's size.
  expect(
    (await ada.send(`blobs/${id}/parts/3`, { method: "PUT", body: bytes(1) }, { upload: uploadID }))
      .status,
  ).toBe(400);
  expect(
    (
      await ada.send(
        `blobs/${id}/parts/1`,
        { method: "PUT", body: bytes(1) },
        { upload: "another" },
      )
    ).status,
  ).toBe(404);
  const part = async (number: number, body: Uint8Array<ArrayBuffer>) =>
    (
      await ada.send(`blobs/${id}/parts/${number}`, { method: "PUT", body }, { upload: uploadID })
    ).json();
  const parts = [await part(1, bytes(partSize, 1)), await part(2, bytes(10, 2))];
  expect(parts).toEqual([
    { partNumber: 1, etag: expect.any(String) },
    { partNumber: 2, etag: expect.any(String) },
  ]);
  const done = await ada.json("POST", `blobs/${id}/complete`, { parts }, { upload: uploadID });
  expect([done.status, await done.json()]).toEqual([200, {}]);
  const stored = new Uint8Array(
    await (
      await ada.send(`blobs/${id}`, { headers: { range: `bytes=${partSize - 1}-` } })
    ).arrayBuffer(),
  );
  expect(stored).toEqual(Uint8Array.of(1, ...bytes(10, 2)));

  // Once complete, the upload is gone: parts for it tell the client to reserve again, which reports the blob stored.
  expect(
    (await ada.send(`blobs/${id}/parts/1`, { method: "PUT", body: bytes(1) }, { upload: uploadID }))
      .status,
  ).toBe(404);
  expect(await (await ada.json("POST", `blobs/${id}`, { size, multipart: true })).json()).toEqual({
    kind: "complete",
  });

  const short = blobID();
  const upload = await (
    await ada.json("POST", `blobs/${short}`, { size: partSize + 20, multipart: true })
  ).json<{ uploadID: string }>();
  const only = await (
    await ada.send(
      `blobs/${short}/parts/1`,
      { method: "PUT", body: bytes(partSize) },
      { upload: upload.uploadID },
    )
  ).json();
  const completed = await ada.json(
    "POST",
    `blobs/${short}/complete`,
    { parts: [only] },
    { upload: upload.uploadID },
  );
  expect(completed.status).toBe(400);
  expect((await ada.send(`blobs/${short}`)).status).toBe(404);
});

test("a reservation bounds the bytes its parts hold, however they are sent", async () => {
  const ada = testRelay().as("ada@example.com");
  const id = blobID();
  const { uploadID } = await (
    await ada.json("POST", `blobs/${id}`, { size: PART_BYTES + 10, multipart: true })
  ).json<{ uploadID: string }>();
  const status = async (number: number, body: Uint8Array<ArrayBuffer>) =>
    (await ada.send(`blobs/${id}/parts/${number}`, { method: "PUT", body }, { upload: uploadID }))
      .status;
  // Each part fits the reservation on its own, but two full parts would hold nearly twice it.
  expect(await status(2, bytes(PART_BYTES))).toBe(400);
  // Every part but the last is PART_BYTES, and the last holds the rest.
  expect(await status(1, bytes(10))).toBe(400);
  expect(await status(2, bytes(10))).toBe(200);
  expect(await status(1, bytes(PART_BYTES))).toBe(200);
});

test("an upload that fails, or a blob deleted while uploading, has its parts aborted", async () => {
  const ada = testRelay().as("ada@example.com");
  const size = PART_BYTES + 10;
  const reserve = async (id: string) =>
    (
      await (
        await ada.json("POST", `blobs/${id}`, { size, multipart: true })
      ).json<{
        uploadID: string;
      }>()
    ).uploadID;
  // Whether the bucket still takes parts for an upload.
  const open = (id: string, uploadID: string) =>
    env.FILES.resumeMultipartUpload(`${ada.spaceID}/${id}`, uploadID)
      .uploadPart(1, bytes(1))
      .then(
        () => true,
        () => false,
      );

  const failed = blobID();
  const first = await reserve(failed);
  const completed = await ada.json(
    "POST",
    `blobs/${failed}/complete`,
    { parts: [{ partNumber: 1, etag: "missing" }] },
    { upload: first },
  );
  expect(completed.status).toBe(404);
  expect(await open(failed, first)).toBe(false);

  const deleted = blobID();
  const uploadID = await reserve(deleted);
  expect((await ada.send(`blobs/${deleted}`, { method: "DELETE" })).status).toBe(200);
  expect(await open(deleted, uploadID)).toBe(false);

  // Uploading the whole blob in one request ends its multipart upload.
  const replaced = blobID();
  const started = await reserve(replaced);
  expect(
    await (await ada.json("POST", `blobs/${replaced}`, { size, multipart: false })).json(),
  ).toEqual({ kind: "reserved" });
  expect((await ada.send(`blobs/${replaced}`, { method: "PUT", body: bytes(size) })).status).toBe(
    200,
  );
  expect(await open(replaced, started)).toBe(false);

  // So does one started while the blob's single request was still arriving.
  const racing = blobID();
  expect(
    await (await ada.json("POST", `blobs/${racing}`, { size, multipart: false })).json(),
  ).toEqual({ kind: "reserved" });
  const body = new FixedLengthStream(size);
  const putting = ada.send(`blobs/${racing}`, {
    method: "PUT",
    body: body.readable,
    headers: { "content-length": String(size) },
  });
  const late = await reserve(racing);
  const writer = body.writable.getWriter();
  await writer.write(bytes(size));
  await writer.close();
  expect((await putting).status).toBe(200);
  expect(await open(racing, late)).toBe(false);
});

test("a blob deleted while its single request is still arriving leaves nothing behind", async () => {
  const ada = testRelay().as("ada@example.com");
  const size = 10;
  const putWhileDeleting = async (id: string, beforeFinishing: () => Promise<unknown>) => {
    expect((await ada.json("POST", `blobs/${id}`, { size, multipart: false })).status).toBe(200);
    const body = new FixedLengthStream(size);
    const putting = ada.send(`blobs/${id}`, {
      method: "PUT",
      body: body.readable,
      headers: { "content-length": String(size) },
    });
    expect((await ada.send(`blobs/${id}`, { method: "DELETE" })).status).toBe(200);
    await beforeFinishing();
    const writer = body.writable.getWriter();
    await writer.write(bytes(size));
    await writer.close();
    return putting;
  };

  const deleted = blobID();
  await putWhileDeleting(deleted, async () => {});
  expect(await env.FILES.head(`${ada.spaceID}/${deleted}`)).toBeNull();
  expect((await ada.send(`blobs/${deleted}`)).status).toBe(404);

  // Reserved again with another size, the blob does not take the late upload's object as its own.
  const reserved = blobID();
  await putWhileDeleting(reserved, () =>
    ada.json("POST", `blobs/${reserved}`, { size: 1, multipart: false }),
  );
  expect(await env.FILES.head(`${ada.spaceID}/${reserved}`)).toBeNull();
  expect(await (await ada.send("blobs")).json()).toMatchObject({
    blobs: [{ blobID: reserved, size: 1, complete: false }],
  });
});

test("files keep to the relay's limits", async () => {
  const ada = testRelay({ maxBlobBytes: 100, quotaBytes: 150 }).as("ada@example.com");
  expect(
    (await ada.json("POST", `blobs/${blobID()}`, { size: 101, multipart: false })).status,
  ).toBe(413);
  expect(
    (await ada.json("POST", `blobs/${blobID()}`, { size: 100, multipart: false })).status,
  ).toBe(200);
  const refused = await ada.json("POST", `blobs/${blobID()}`, { size: 51, multipart: false });
  expect([refused.status, await refused.json()]).toEqual([
    413,
    { error: "This would take your files past their limit of 150 bytes" },
  ]);
  expect((await ada.json("POST", `blobs/${blobID()}`, { size: 0, multipart: false })).status).toBe(
    400,
  );
  expect((await ada.json("POST", "blobs/not-an-id", { size: 1, multipart: false })).status).toBe(
    400,
  );
});

test("an account reaches only its own space's files", async () => {
  const relay = testRelay();
  const [ada, bob] = [relay.as("ada@example.com"), relay.as("bob@example.com")];
  const id = blobID();
  await ada.json("POST", `blobs/${id}`, { size: 1, multipart: false });
  await ada.send(`blobs/${id}`, { method: "PUT", body: bytes(1) });
  expect((await bob.send(`blobs/${id}`, {}, {}, ada.spaceID)).status).toBe(403);
  expect((await bob.send(`blobs/${id}`, { method: "DELETE" }, {}, ada.spaceID)).status).toBe(403);
  expect((await bob.send("blobs", {}, {}, ada.spaceID)).status).toBe(403);
  expect((await bob.send(`blobs/${id}`)).status).toBe(404);
  expect((await relay.request(ada.url(`blobs/${id}`))).status).toBe(401);
  // Requests that change data refuse other sites, as sync's POSTs do.
  expect(
    (
      await ada.send(`blobs/${id}`, {
        method: "DELETE",
        headers: { "sec-fetch-site": "cross-site" },
      })
    ).status,
  ).toBe(403);
  expect((await ada.send(`blobs/${id}`)).status).toBe(200);
});

test("a relay without a bucket refuses file routes, and unknown file paths are refused", async () => {
  const ada = testRelay(false).as("ada@example.com");
  expect((await ada.send("blobs")).status).toBe(404);
  const withFiles = testRelay().as("ada@example.com");
  expect((await withFiles.send(`blobs/${blobID()}/other`)).status).toBe(404);
  expect((await withFiles.send("blobs", { method: "POST" })).status).toBe(405);
});

test("deleting a space's blobs removes every object under it", async () => {
  const ada = testRelay().as("ada@example.com");
  const ids = [blobID(), blobID()];
  for (const id of ids) {
    await ada.json("POST", `blobs/${id}`, { size: 3, multipart: false });
    await ada.send(`blobs/${id}`, { method: "PUT", body: bytes(3) });
  }
  const other = testRelay().as("bob@example.com");
  const kept = blobID();
  await other.json("POST", `blobs/${kept}`, { size: 3, multipart: false });
  await other.send(`blobs/${kept}`, { method: "PUT", body: bytes(3) });

  await deleteSpaceBlobs(env.FILES, ada.spaceID);
  for (const id of ids) expect((await ada.send(`blobs/${id}`)).status).toBe(404);
  expect((await other.send(`blobs/${kept}`)).status).toBe(200);
});

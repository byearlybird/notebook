# Starling

Starling is a local-first sync database for the browser, with a SQLite relay on Cloudflare Workers. Apps read and write a local database in IndexedDB, edits work offline, and changes sync through a relay that puts every change in one order, end-to-end encrypted; files sync through R2. This folder holds the SDK that the studio apps are built with, and the database and relay under it. Node runs the tooling, tests and scripts, [Vite+](https://viteplus.dev) builds, tests, lints and formats, and pnpm manages the workspace.

## Test

From the studio root:

```bash
pnpm install
pnpm check
pnpm test
pnpm typecheck
pnpm build
```

`pnpm check` formats with Oxfmt, lints with Oxlint and type-checks, with studio's settings in its root `vite.config.ts`; `pnpm fmt` and `pnpm lint --fix` fix what they can. Tests sit beside the code they cover as `*.test.ts` or `*.test.tsx`, and `pnpm test` runs the `test` block of every package's `vite.config.ts`. Tests named `*.worker.test.ts` run inside workerd with the Worker's bindings; the rest run on Node, with a DOM from happy-dom for React and the client's session. Sync tests on Node reach a real relay through `@byearlybird/starling-server/test-utils`.

`pnpm bench` measures local database operations against Dexie and Dexie Cloud in headless Chromium; pass `--baseline ref:label,...` to compare against earlier commits. Results: [packages/client/bench/results.md](packages/client/bench/results.md).

## Building an app

Apps use three packages, private to this workspace; see [starling-packages](../../docs/decisions/starling-packages.md) for why they are laid out this way and no longer published:

| Package                                                     | Runs    | Gives                                                                                                                      |
| ----------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| [`@byearlybird/starling-client`](packages/client/README.md) | Browser | `openClient`: the local-first database, and the session that signs in with an emailed code and syncs, end-to-end encrypted |
| [`@byearlybird/starling-react`](packages/react/README.md)   | Browser | `ClientProvider`, `useClient`, `useQuery`, `useSyncStatus` and `useFileStatus`                                             |
| [`@byearlybird/starling-server`](packages/server/README.md) | Worker  | `createServer`: sign-in, key bundles, sync and files under `/relay/`, with the D1 schema                                   |

```ts
// src/client.ts
import { collection, openClient, type } from "@byearlybird/starling-client";

type Todo = { id: string; title: string; done: boolean };
export const client = await openClient({
  name: "todos",
  collections: { todos: collection({ schema: type<Todo>(), key: "id" }) },
});

// worker/index.ts
import { consoleEmail, createServer } from "@byearlybird/starling-server";
export { SpaceObject } from "@byearlybird/starling-server";
const server = createServer<Env>({
  spaces: (env) => env.SPACES,
  accounts: (env) => env.ACCOUNTS,
  email: () => consoleEmail,
});
export default {
  fetch: (request, env) => server.serve(request, env) ?? new Response("Not found", { status: 404 }),
} satisfies ExportedHandler<Env>;
```

The [server README](packages/server/README.md) has the full Worker and `wrangler.jsonc`, the [client README](packages/client/README.md) the session's states and its encryption provider ([encryption](../../docs/decisions/encryption.md)), and the [database README](packages/client/src/db/README.md) collections, queries, indexes, sync and files.

## Layout

| Path                                                              | Contents                                                                                                                                                           |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`packages/client`](packages/client/README.md)                    | `@byearlybird/starling-client`, the browser side of an app: [the database](packages/client/src/db/README.md), and its session's sign-in, encryption and local data |
| [`packages/react`](packages/react/README.md)                      | `@byearlybird/starling-react`, React bindings for the client                                                                                                       |
| [`packages/server`](packages/server/README.md)                    | `@byearlybird/starling-server`, the Worker side of an app: sign-in, key bundles and [the relay](packages/server/src/relay/README.md), and the accounts D1 schema   |
| [`packages/protocol`](packages/protocol/README.md)                | `@starling/protocol`, the wire format between the database and the relay, and its parsing                                                                          |
| [`docs/decisions/`](../../docs/decisions/README.md) (studio root) | Decision records for Starling and the apps                                                                                                                         |

The database and the relay both use the protocol and never each other. The client builds on the database and React on the client; apps use the client, React and the server. Each folder's README lists the requirements its modules meet. All code follows the [code conventions](../../docs/decisions/code-conventions.md): failures on bad input return a `Result`, unions are told apart by `kind` and handled with exhaustive `switch`es, and IDs and log positions are branded types. Start with the [client README](packages/client/README.md) for building an app, and the [database README](packages/client/src/db/README.md) for how the database works.

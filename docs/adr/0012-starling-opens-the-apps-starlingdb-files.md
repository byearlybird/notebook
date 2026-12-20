# 0012. Starling's client opens the app's StarlingDB files

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

Starling's session knew no database: it drove the app's data through four callbacks. What filled them in lived in `@studio/app`: a file per account space, joining what a device made signed out, reloading a file opened without sync, and hearing a refused sync. That is the rule [0001](0001-starling-as-private-workspace-packages.md) calls the part apps most often get wrong, and it sat outside the packages that exist to own it. Each app wired six pieces by hand, and an app outside this workspace would have had none of it.

## Decision

We will have `@byearlybird/starling-client` own what joins a session to StarlingDB. `connect` gives StarlingDB's client its device name, its `fetch` and each file's open options, and `openAccount` opens the session over the app's data. An app supplies only how to open its data as one handle, whether it is empty, and how to copy it. The session's callbacks and replaceable parts are no longer public.

## Alternatives

- **Leave it in `@studio/app`.** Starling could not leave this repo without the apps' shared UI package, or without its hardest rule.
- **Have Starling create the StarlingDB client from a list of databases.** The shortest call for Plates, but the notebook opens a file per notebook, under names it kept from before, through one handle over all of them. An API shaped for one file would have needed a second way in.
- **Keep the session free of any database behind an adapter interface.** That is what the callbacks were. StarlingDB is the only database Starling syncs, so the adapter had one implementation and every app had to supply it.

## Consequences

- An app's wiring is two calls around `createClient`, and the storage and file names are spelled once.
- The client now depends on `@starlingdb/worker` for its open options, and its file tests run against StarlingDB in memory. A change to those options is a change here.
- `openAccount` returns one object for the session and the files to show, and its `subscribe` tells of both, so a listener may be called when what it reads has not changed.
- The data half is exported from `/testing` for apps' own joining tests. That is a second, smaller surface to keep working.
- `connect` reads `localStorage` and reloads the page itself, so it runs only in a page. The session inside can still be tested without one.

## Revisit when

- Starling should sync a database other than StarlingDB.
- StarlingDB can start syncing a file that is already open, which would remove the wait for `target` and the reload.

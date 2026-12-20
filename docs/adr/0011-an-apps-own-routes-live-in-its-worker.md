# 0011. An app's own routes live in its Worker, not in the sync server

- **Status:** Accepted
- **Date:** 2026-12-19
- **Supersedes:** the part of [0008](0008-calendars-over-caldav.md) that put the notebook's CalDAV route on `earlybird-sync`

## Context

`earlybird-sync` serves every app, and Starling's server took a `routes` option so an app could add routes beside sign-in and sync. Its one use was the notebook's CalDAV relay. That put one app's code, and the one place a person's data is seen unsealed, in the Worker every app shares, and it made the server's public API include running whatever an app hands it. Starling is meant to be able to leave this repo and serve apps the studio does not write, and such a server cannot run its apps' code.

## Decision

We will keep an app's own routes in the Worker that serves its page. Starling's server serves only Starling's routes and has no option to add others. A route that needs to know who is signed in asks the sync server's `me` with the request's cookie.

## Alternatives

- **Keep `routes`.** No change now, and the shared Worker keeps growing with each app's needs. It is also the option an outside app could not be given.
- **A route in `apps/sync` beside Starling's, outside the package.** Removes the option but leaves app code in the shared Worker, and the next app's route lands there too.
- **Export the server's session lookup for app Workers to call.** Each app's Worker would need the accounts database bound, which gives it every account rather than one answer.

## Consequences

- `earlybird-sync` holds no app's code, and deploying one app's route no longer deploys the server every app signs in through.
- The CalDAV relay now sees the app password in the notebook's Worker rather than in `earlybird-sync`. It still stores and logs nothing.
- Each CalDAV request costs one more hop: the notebook's Worker asks `me` over its service binding before it relays. `me` also renews the session, so the hop is a write to the accounts database where the route used to read, once for each calendar a refresh reads.
- Development has no Worker in front of the page, so the notebook's Vite config runs its Worker for that one route. That is code only development uses.
- A Workers Preview has no binding to the sync server, so calendars do not work there, as sign-in already does not.

## Revisit when

- Several apps need the same route, which would make it Starling's to serve.
- Asking `me` per request becomes a cost worth a signed token the app's Worker can check itself.

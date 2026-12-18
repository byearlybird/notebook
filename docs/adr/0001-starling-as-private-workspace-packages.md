# 0001. Starling is private workspace packages that serve only the studio apps

- **Status:** Accepted
- **Date:** 2026-11-04

## Context

Every studio app needs the same sign-in, sessions, key bundles and the rule that a device's local data belongs only to the account signed in. That rule is the part apps most often get wrong, so it belongs in shared code rather than in each app. Starling was first published to npm as a general SDK, and it kept options that an outside app might want while the studio apps were its only consumers.

## Decision

We will keep Starling as three packages private to this workspace: `starling-client` for the page, `starling-server` for the Worker, and `starling-protocol` for what both share, with dependencies pointing one way, client → protocol ← server. Apps depend on them with `workspace:*` and build their TypeScript source directly. We will remove any public option or feature no studio app uses, except what lets an app already in use change without an SDK release, such as storage `names`.

## Alternatives

- **Publishing to npm.** It cost a build per package, declaration tsconfigs, a release workflow and a version bump in every app, with no consumer outside this repo.
- **Keeping features for apps outside the repo.** Query operators, pagination and `count` were kept that way and later removed without any app having used them. Unused surface is dead weight, here as anywhere else.
- **Shared types inside the client or the server package.** One side would then depend on the other. A third package keeps page code and Worker code apart and the direction visible.

## Consequences

- An SDK change reaches the apps in the same commit, and each app's build type-checks the SDK source under that app's tsconfig.
- There is no build step, release or version to manage.
- The packages can't be installed outside this repo. The versions on npm are deprecated.
- A feature removed as unused has to be written again when an app needs it.
- An SDK change can break an app's build, since there is no pinned version between them.

## Revisit when

- An app outside this repository needs Starling.
- The API has stayed still long enough that publishing would cost less than it did.

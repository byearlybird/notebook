# Compaction by clients

2026-10-13

An uncompacted log grows with every edit ever made, and a new device replays all of them. Folding old entries on the server needs the plaintext, which [encryption](encryption.md) keeps from it, so only a client holding the key can fold the log. Snapshots of a client's whole state would make one device encrypt and upload everything at once, which could take long enough to fail on a slow connection.

## Decision

- **Clients fold stretches of the log into segments.** For each record a segment holds at most three mutations with the same effect on any earlier state: a deletion alone, since deletion is permanent; otherwise the updates before the first creation, that creation, and the updates after it, composed field by field. Merging segments is the same fold.
- **The relay chooses the work from metadata,** one job at a time: merge the newest segments once enough of one level accumulate, otherwise fold the oldest entries after the last segment, bounded by entry count and payload size. Each entry is rewritten about once per level.
- **Segments stream** in parts that each fit a payload, with records in order, so a merge reads one part of each input at a time and uploads as it goes. The relay swaps the input for the segment in one transaction, only if the input is unchanged.
- **A segment applies from any position inside it.** A device inside a segment's range gets the whole segment and applies it over its data. This holds because no update precedes its record's first creation in the log, which clients guarantee by updating only records they can see and pushing in order.
- **Compaction waits for recent devices.** The relay compacts only up to the earliest position of devices that pulled within 30 days, so they catch up from entries instead of downloading the segment around them.
- **Encryption binds each part to its place:** space, range, epoch, key ID, index and whether it is last, so the relay cannot move a part, relabel its range or drop a segment's last parts.
- **Device mutation IDs live beside the log,** so retried pushes stay idempotent after their entries are gone, and each segment records every device's last mutation it holds.
- **It is opportunistic.** The leading tab asks a minute after sync starts, then every ten minutes, and runs up to eight jobs. A failed job changes nothing, and sync never waits for compaction.

## Consequences

- Storage grows with records ever created, plus bounded unmerged levels and the uncompacted tail. Deleted records keep a small marker for good, so a late update cannot bring them back.
- A device away longer than 30 days downloads every segment its position falls in or before. Its records stay visible meanwhile, and its unsynced changes stay pending.
- A key holder could upload a wrong segment, but could already push anything. The relay can withhold or drop segments, but cannot alter or reorder them unnoticed.

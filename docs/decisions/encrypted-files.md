# Encrypted files

2026-10-13

A transaction holds at most 786,404 bytes once encrypted, and every record syncs to every device, so files cannot live in records. Attachments must stay as private as the records that name them: the server must not read them or learn their names or types.

## Decision

- **A file travels apart from records, as a blob in R2 behind the app's Worker.** A record holds a `FileRef`: a random blob ID, the size, media type, chunk size and key. Uploads go through the Worker, whose session already says who may use which space, rather than presigned URLs, which need S3 credentials and bucket CORS. Parts of at most 64 MiB stay under Workers' request size limit.
- **Each file has its own random key, kept in its reference.** The account key encrypts the reference wherever the record syncs and never touches the file. This lets one file be shared without sharing the account, and lets the account's key change without re-encrypting blobs.
- **Files are sealed in 64 KiB AES-GCM chunks.** A key seals exactly one immutable file, so a chunk's nonce is its index and uploads resume part by part. The additional data marks the last chunk, so chunks cannot be reordered or the file cut short. A file range maps to a blob range, so media can seek.
- **Uploads are local-first.** `files.put` keeps the file on the device, and the record that names it commits and syncs at once; the leading tab uploads queued files while sync runs. Another device may see a reference before its blob and shows the file as pending.
- **The relay counts, clients collect.** Each space's object records its blobs' sizes for a quota and gives each reservation one multipart upload. Only clients can read which files records name, so the leading client deletes blobs no record names once the relay's clock says they are a week old, and re-uploads a named file the relay lacks. Deleting a space deletes its blobs.

## Consequences

- The server sees how many files a space has, their sizes to within 16 bytes a chunk, and when they move; not their contents, names or types.
- An unnamed blob stays, and counts towards the quota, for a week.
- A file whose only copy was evicted from the uploading device, then lost at the relay, cannot come back.
- The log keeps every reference, so deleting a record does not erase the key that opens its file.

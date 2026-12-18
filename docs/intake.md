# Synthetic batch intake · V2.1.3

The default application and local rehearsal install no upload routes. The [intake tests](../backend/tests/document-intake/intake.test.ts) supply an explicit absolute, private directory to createApp with the authenticated access context. Use a dedicated disposable root per database, outside the web root. The adapter needs a local filesystem supporting exclusive creation, hard links and file and directory sync. Never point recovery at a directory used by another installation.

## Receipt and recovery

Use the authenticated session and exact HTTPS origin. All paths below start at `/api/v1`. Never send an owner, filename as an identifier, path or storage key.

| Request                             | Contract                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST /imports                       | Send a fresh UUID key and ordered slots. Each slot carries its own UUID key, exact size in bytes, format (png, jpeg, pdf or text) and optional hint (card, chequing, savings or unknown). HTTP 202 acknowledges only the reservation. Identical replay returns the original acknowledgement. |
| POST /imports/{id}/documents/{slot} | Use the slot key in the path. Send one multipart file named file with the matching MIME type. Use a UTF-8 text file part for pasted text. A 202 returns batch, slot, job and receipt time in Unix milliseconds after storage and database commit.                                            |
| GET /imports/{id}                   | Returns the ordered manifest with receipt flags, expected and received counts, receipt revision, expiry and safeToClose. Only a fully received unexpired batch is safe to leave.                                                                                                             |
| GET /imports                        | Returns up to 128 recent owner batches, newest first. Neither poll extends session idle time.                                                                                                                                                                                                |

Persist the manifest before the first request. If file seven stalls, poll for the batch and resend missing slots, or replay the original set with its original slot mapping. After a lost batch reply, repeat the reservation first. A slot with a matching owner-scoped SHA-256 fingerprint replays the original receipt. Changed content under the same slot returns 409. A deliberate repeat uses a new slot. The server makes no transaction-matching decision.

## Trial limits and failure handling

[Backend appConfig.upload](../backend/src/config/app.config.ts) owns enabled formats, upload limits, per-owner capacity and multipart settings. The parser owns MIME and signature validation. One file per request is a protocol invariant. Adding a format requires validator and downstream support. Text is staging-only. Keep the binary ceiling within the [worker source limit](../intelligence/src/intelligence/config/app_config.py). The cross-runtime test checks this. Drain outstanding reservations before tightening policy. Keep transfer lanes below the database connection budget.

- Reserve up to ten files and 60 MiB in total. Each binary file is at most 12 MiB and pasted text at most 64 KiB. Allow 8 KiB extra for multipart framing. Manual requests retain their 16 KiB limit.
- Two transfers per owner can hold a database connection each for the duration of a stream. A 60-second timer bounds reading. PostgreSQL advisory locks coordinate transfers and exclusive restart recovery. No financial row lock spans upload. A third simultaneous transfer returns 429.
- Two unexpired reservations per owner permit up to 120 MiB of declared content. Capacity is reserved at creation even for an interrupted batch. Without the later cancellation and worker lifecycle, reservations remain active for seven days. This is not a total disk usage guarantee.
- A missing or revoked session returns 401. Wrong origins return 403. Unknown owner-scoped identifiers return 404. Expired or changed operations return 409. Oversized inputs return 413 and invalid file metadata or signatures return 422. On a transport failure or 503, resolve progress before retrying.
- The [storage adapter](../backend/src/infrastructure/storage/local-storage.adapter.ts) syncs a private temporary file and publishes an opaque name before the [repository](../backend/src/document-intake/document.repository.ts) records a single job and receipt in one row. Registration rechecks the owner, session and expiry. A crash or uncertain commit can leave extra bytes. At startup, recovery removes unregistered managed keys and preserves committed ones.

## Rollout boundary

[Schema version 10](../backend/src/infrastructure/database/migrations/document-intake.migration.ts) extends operation routing and adds owner-protected tables. A failed migration rolls back atomically. Earlier clients reject newer schemas. Disable intake by omitting the root while keeping the compatible application version. Use disposable clusters for rollback rehearsals. No live migration is authorized.

File signatures do not establish decodability. The [delivery test](../integration/contracts/delivery.test.ts) exercises a synthetic worker. Real decoding, text interpretation, page and pixel limits, active expiry deletion, user cancellation, source review and browser upload controls are deferred. No financial event is written. Keep synthetic-only operation until security and lifecycle review.

Run `./node_modules/.bin/vitest run backend/tests/document-intake backend/tests/infrastructure/storage` for focused checks and `npm run verify` for the full suite.

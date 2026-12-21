# Synthetic batch intake and source lifecycle

The default application and ordinary local rehearsal install no upload routes. The [intake tests](../backend/tests/document-intake/intake.test.ts) supply an explicit absolute, private directory to createApp with the authenticated access context. Use a dedicated disposable root per database, outside the web root. The adapter needs a local filesystem supporting exclusive creation, hard links and file and directory sync. Never point recovery at a directory used by another installation.

## Receipt and recovery

Use the authenticated session and exact HTTPS origin. All paths below start at `/api/v1`. Never send an owner, filename as an identifier, path or storage key.

| Request                             | Contract                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST /imports                       | Send a fresh UUID key and ordered slots. Each slot carries its own UUID key, exact size in bytes, format (png, jpeg, pdf or text) and optional hint (card, chequing, savings or unknown). HTTP 202 acknowledges only the reservation. Identical replay returns the original acknowledgement. |
| POST /imports/{id}/documents/{slot} | Use the slot key in the path. Send one multipart file named file with the matching MIME type. Use a UTF-8 text file part for pasted text. A 202 returns batch, slot, job and receipt time in Unix milliseconds after storage and database commit.                                            |
| GET /imports/{id}                   | Returns the ordered manifest with per-file status, expected and received counts, action revision, expiry and safeToClose. Only a fully received, active batch reports safeToClose.                                                                                                           |
| GET /imports                        | Returns up to 128 recent owner batches, newest first. Neither poll extends session idle time.                                                                                                                                                                                                |

Keep the proposed manifest in memory through the reservation response. The server preserves the acknowledged manifest. If file seven stalls, poll for the batch and resend missing slots, or replay the original set with its original slot mapping. After a lost batch reply, repeat the reservation first. A slot with a matching owner-scoped SHA-256 fingerprint replays the original receipt. Changed content under the same slot returns 409. A deliberate repeat uses a new slot. The server makes no transaction-matching decision.

## V2.1.11 · Upload and return

The authenticated workspace exposes [Documents](../frontend/src/document-intake/Documents.tsx) when the server explicitly advertises synthetic intake through the X-Document-Intake response header. The browser sends PNG, JPEG and PDF files one at a time. It uses generated multipart names and keeps file references in memory only. A transfer failure leaves other files eligible. Pause aborts the current request and refreshes receipts. Until the server acknowledges all slots, remain on Documents or return later and reselect either the full set or the missing files in their original order. Matching uses position, type and size. Those checks cannot identify a different file of the same size and type. The server independently verifies replays of existing receipts.

[Batch cards](../frontend/src/document-intake/BatchCard.tsx) separate receipt counts from processing. They show a single outcome and keep unreadable items visible. A four-second passive poll checks for changes while processing is pending. A failed request offers manual refresh. Leaving Documents aborts its requests. Logout removes the view and session expiry requires sign-in. Batch expiry removes upload actions. A visible successful result describes extraction only. It has no financial effect.

[Action handlers](../backend/src/document-intake/batch.routes.ts) use an authenticated session, the exact origin and the current revision. Both commands accept a fresh UUID key and integer revision. Replaying the same operation returns current progress. Changed intent or a stale revision returns 409. Refresh before deciding again.

- `POST /imports/{id}/cancel` closes unreceived slots and cancels queued, leased and ready jobs. Published drafts remain. Cancellation leaves the original capacity reservation in place until expiry.
- `POST /imports/{id}/documents/{slot}/retry` also takes a replacement slot with a fresh UUID, format and byte size. Only failed or quarantined slots can be replaced. Upload the bytes to the new slot. A lost transfer can resume against that slot. The original deadline and other slots stay fixed.

[Migration 16](../backend/src/infrastructure/database/migrations/batch-actions.migration.ts) keeps the original reservation for replay and exposes the active manifest to the existing worker. Revisions count accepted actions, historical receipts and settled jobs. Transitions between unfinished reading states do not invalidate an action. The owner storage lock excludes concurrent transfers while unfinished jobs are locked for cancellation or replacement. [Regression tests](../backend/tests/document-intake/batch-actions.test.ts) cover stale decisions, exact replay, changed intent and preserving successful receipts.

The [Chrome journeys](../integration/e2e/workspace-journeys.mjs) enable private temporary storage only for the two document cases. One leaves the jobs queued across a new login. The second uses deterministic synthetic worker replies to exercise real claim, settlement and replacement. These checks use signature-only fixture bytes and exercise no OCR. The browser dimensions and CSS zoom checks are simulations. Physical-device testing remains outstanding.

## Trial limits and failure handling

[Backend appConfig.upload](../backend/src/config/app.config.ts) owns enabled formats, upload limits, per-owner capacity and multipart settings. The parser owns MIME and signature validation. One file per request is a protocol invariant. Adding a format requires validator and downstream support. Text is staging-only. Keep the binary ceiling within the [worker source limit](../intelligence/src/intelligence/config/app_config.py). The cross-runtime test checks this. Drain outstanding reservations before tightening policy. Keep transfer lanes below the database connection budget.

- Reserve up to ten files and 60 MiB in total. Each binary file is at most 12 MiB and pasted text at most 64 KiB. Allow 8 KiB extra for multipart framing. Manual requests retain their 16 KiB limit.
- Two transfers per owner can hold a database connection each for the duration of a stream. A 60-second timer bounds reading. PostgreSQL advisory locks coordinate transfers and exclusive restart recovery. No financial row lock spans upload. A third simultaneous transfer returns 429.
- Two unexpired reservations per owner permit up to 120 MiB of declared content. Capacity is reserved at creation even for an interrupted batch. Without the later cancellation and worker lifecycle, reservations remain active for seven days. This is not a total disk usage guarantee.
- A missing or revoked session returns 401. Wrong origins return 403. Unknown owner-scoped identifiers return 404. Expired or changed operations return 409. Oversized inputs return 413 and invalid file metadata or signatures return 422. On a transport failure or 503, resolve progress before retrying.
- The [storage adapter](../backend/src/infrastructure/storage/local-storage.adapter.ts) syncs a private temporary file and publishes an opaque name before the [repository](../backend/src/document-intake/document.repository.ts) records a single job and receipt in one row. Registration rechecks the owner, session and expiry. A crash or uncertain commit can leave extra bytes. Recovery removes orphaned keys and retains only eligible originals.

## V2.1.10 · Original access and disposal

The [source routes](../backend/src/document-intake/source-lifecycle.routes.ts) use the authenticated session and the immutable batch and slot identifiers. Only a published source qualifies. Requests never accept a storage path. Both endpoints are unavailable without explicitly enabled synthetic intake.

- `GET /imports/{id}/documents/{slot}/original` returns a bounded binary attachment with no-store and nosniff. The [storage adapter](../backend/src/infrastructure/storage/local-storage.adapter.ts) verifies the owner-scoped digest and size on the same snapshot returned. The service checks the session after reading and checks the cutoff again before returning. Missing, withdrawn, expired and ineligible receipts return 404. Storage failures can return a generic 503. A saved client copy is outside server deletion control.
- `DELETE /imports/{id}/documents/{slot}/original` requires the exact origin. Repeated calls withdraw the same immutable source. A 204 means removal completed or the source was absent. A 202 with `cleanup_pending` means access is withdrawn and physical removal will retry. This action preserves the receipt and draft. The synthetic review-complete test invokes the same service. There is no financial approval or real review-complete action here.

[Reconciliation](../backend/src/document-intake/source-lifecycle.service.ts) runs at startup and every 60 seconds while intake is running. A sweep skips overlapping polls. The owner storage lock excludes transfers during enumeration. Missing and expired sources invalidate unfinished jobs. Failed, quarantined, cancelled and withdrawn files become deletion candidates. The transaction commits before unlinking. Failed unlinks retry on later sweeps. The deadline remains seven days from the original batch reservation. The access decision does not wait for a sweep. Physical deletion can lag during downtime or storage failure.

Use a dedicated, mounted root. Starting against an empty replacement root treats originals as lost. Verify the intended mount before startup. Exclude the entire source directory and decoder scratch from backups. Never back up a raw ready queue. Hosted backup, log, cache and deletion controls require separate operational verification before real use.

## Rollout boundary

[Schema version 10](../backend/src/infrastructure/database/migrations/document-intake.migration.ts) extends operation routing and adds owner-protected tables. A failed migration rolls back atomically. Earlier clients reject newer schemas. Disable intake by omitting the root while keeping the compatible application version. Use disposable clusters for rollback rehearsals. No live migration is authorized.

File signatures do not establish decodability. The [delivery test](../integration/contracts/delivery.test.ts) exercises a synthetic worker. Real decoding, text interpretation and the financial review UI remain deferred. No financial event is written. Keep synthetic-only operation until security and lifecycle review.

Run `./node_modules/.bin/vitest run backend/tests/document-intake backend/tests/infrastructure/storage` for focused checks and `npm run verify` for the full suite.

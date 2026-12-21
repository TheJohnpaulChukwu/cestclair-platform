# Extraction messages v1

[Synthetic intake](intake.md) can persist receipts and queued work when explicitly configured. The delivery test uses a deterministic dummy decoder. Real decoding and financial writes are disabled. [TypeScript boundary](../backend/src/extraction/extraction.codec.ts) · [Worker validation](../intelligence/src/intelligence/extraction/application/frame_validator.py) · [Wire codec](../intelligence/src/intelligence/messaging/extraction_frame_codec.py) · [Queue](../intelligence/src/intelligence/messaging/job_queue.py) · [OCR](../intelligence/src/intelligence/extraction/ports/ocr_engine.py) · [PDF](../intelligence/src/intelligence/extraction/ports/pdf_extractor.py) · [Source store](../intelligence/src/intelligence/extraction/ports/source_store.py) · [JSON Schema](../shared/schemas/extraction-v1.schema.json)

Every printed evidence field is limited to 512 UTF-16 code units. The generated schema retains maxLength 512 for the structural code-point limit and annotates x-maxUtf16Units 512. Standard schema validators alone cannot enforce the latter. TypeScript checks string length and Python checks the length of UTF-16LE without a byte order mark. A supplementary character consumes two units. Preserve combining sequences and multilingual descriptions without normalization or truncation. Reject the whole frame on overflow, including optional fields. Both peers consume the [same boundary cases](../backend/tests/extraction/extraction-frame.fixtures.ts).

## Delivery

1. The opt-in authenticated intake checks owner, operation and file limits, stages bytes under an opaque key and atomically registers receipt and durable work. A client can leave after acknowledgement of all slots. Transfer, processing and review are separate states. A poll must never renew idle credentials.
2. Bind each delivery to trusted job, source and attempt IDs, each 32 lowercase hexadecimal characters. Materialize a fresh attempt on claim. Queue metadata determines the owner and lease. A matching token alone cannot prove current authority. The manager has queue-only privileges and read-only staging access. Pass only one open source into a decoder denied network and database access.
3. The decoder returns positioned text or rendered regions. OCR and PDF adapters use the same top-left page space. Preserve the original reading, disagreements and unknowns. Never infer an approval or merge from confidence. Publish a complete document or a safe error. An interrupted PDF restarts at page one.
4. Store the reply durably before finishing a claim. A consumer rechecks cancellation, expiry and ownership under lock before committing evidence and status once. Acknowledge after commit. Quarantine incompatible versions without logging payloads. Cancellation invalidates an unfinished attempt. Stale results cannot replace a newer one. No lock spans decoding.
5. The exclusive cutoff for successful originals is the earlier of source review completion and 168 elapsed hours from first intake. Retry cannot extend it. Purge scratch per attempt and delete cancelled or terminally failed sources promptly. On restart, deny expired access, retry deletion and resume only valid unexpired work. Intake enforces the hard cutoff for new receipts. Synthetic disposal and review closure are exercised locally. Independent verification remains pending.

## Durable delivery · V2.1.4

[Migration 11](../backend/src/infrastructure/database/migrations/job-processing.migration.ts) extends each existing receipt in place. The worker role gets schema usage and execution of delivery.claim, delivery.renew, delivery.finish and the v12 delivery.heartbeat_ms getter only. The functions use a fixed search path. Public execution is revoked. The migration creates no login. Provisioning is limited to disposable test databases.

1. The [PostgreSQL adapter](../intelligence/src/intelligence/messaging/postgres_job_queue.py) uses a dedicated autocommit connection. A claim skips locked rows, binds the job and slot to a fresh attempt UUID, and returns receipt metadata privately to the manager. A poll discards at most ten expired, exhausted or unsupported jobs. A null poll can mean there is more work. Text remains staging-only under wire v1.
2. The [manager](../intelligence/src/intelligence/messaging/job_manager.py) runs one cooperative decoder. Trial settings allow a 30-second lease with a heartbeat every 10 seconds and a 120-second maximum per attempt, capped by the original expiry. Database time governs acceptance. Renewal and completion recheck authority after locking. No database transaction stays open during decoding.
3. A transient I/O error requests a retry after one second, then four seconds. A crashed worker loses the job at lease expiry. Both paths share three attempts total. Invalid frames yield a fixed terminal error. A lost finish acknowledgement must be resolved through durable state.
4. A successful finish stores the bounded reply and marks it ready in one transaction. The [owner consumer](../backend/src/job-processing/result-consumer.service.ts) locks a ready row, checks the bound frame and expiry, and marks it published, quarantined or failed. Publication means a durable structured draft. Valid error frames fail with a safe code. It creates no financial entry. Cancellation wins until publication commits. Terminal rows cannot be requeued by the application.

Run `./node_modules/.bin/vitest run backend/tests/job-processing/delivery.test.ts integration/contracts/delivery.test.ts` to reproduce the [lease and race checks](../backend/tests/job-processing/delivery.test.ts) and [offline restart](../integration/contracts/delivery.test.ts). The latter closes the API and its database pool before launching the [test worker](../intelligence/tests/messaging/delivery_peer.py). The test invokes consumption explicitly after restart. The synthetic decoder sends SIGTERM to its own test process during work. No persistent service, user cancellation route or automatic file deletion is enabled. The isolated path is opt-in for synthetic checks.

For rollback, stop polling and retain a schema-compatible reader. Older builds reject newer schema histories. Restore a pre-upgrade disposable snapshot for a full rehearsal reset. Do not discard accepted replies on a live system.

### Delivery policy

[Migration 12](../backend/src/infrastructure/database/migrations/delivery-policy.migration.ts) preserves v11 functions and grants while moving settings to one administrator-controlled row in delivery.policy. Upgrade the database first and explicitly grant existing workers execution of delivery.heartbeat_ms before upgrading Python. The job claim reads the heartbeat alongside the job. Database time still controls expiry and renewal. No worker receives policy table privileges.

Drain workers before changing the singleton. Update the row in one transaction. All settings use milliseconds. Defaults are lease_ms 30000, heartbeat_ms 10000, attempt_ms 120000 and retry_ms [1000, 4000]. Each delay permits one more attempt. A heartbeat must fit at least twice per lease and the attempt budget must cover one lease. The database rejects invalid intervals. To roll back settings restore the previous values after draining. Keep a schema-compatible reader. Use disposable databases only.

### Source integrity and upgrade

[Migration 13](../backend/src/infrastructure/database/migrations/receipt-integrity.migration.ts) scopes claim, renewal and finish to the authenticated database login. Drain existing workers first. The administrator maps each dedicated login to one owner in delivery.worker_owners, grants execution on the recreated delivery.claim function and configures that owner's private directory. Remove mappings before retiring or reusing logins. Do not share logins across owners. Unmapped sessions cannot lease jobs. Workers have no direct table privileges. Upgrade manager and database together in disposable tests. Do not run an older manager against this claim shape.

Each attempt receives the immutable receipt owner, byte count and SHA-256 fingerprint separately from the unchanged v1 job frame. The manager reads at most the expected length plus one, verifies length and SHA-256 over the UTF-8 owner, one zero byte and the snapshot, then sends that same immutable buffer to the child. A missing, unsafe or mismatching source follows bounded I/O retries, with no ready reply. Exhaustion fails the job. Restoring identical bytes before exhaustion allows recovery. A replay receipt confirms prior intake only. Never replace a registered fingerprint from disk. This assumes a trusted manager and database, with no protection against a compromised issuer.

### Result queue boundary

The [consumer](../backend/src/job-processing/result-consumer.service.ts) depends on the [result queue port](../backend/src/job-processing/job-queue.port.ts). It decides whether a frame matches trusted metadata. The [PostgreSQL adapter](../backend/src/job-processing/postgres-result-queue.adapter.ts) owns row locking, durable settlement and commit. A different provider must preserve cancellation, expiry and replay safety. Intake still registers work atomically with the PostgreSQL receipt. An external broker would need reliable forwarding from that transaction.

### Worker lifecycle

[run_worker](../intelligence/src/intelligence/messaging/postgres_worker.py) takes a trusted connection configuration and an asynchronous decoder. It runs in the foreground on a POSIX main event loop. Only the synthetic integration peer wires a decoder today.

- The [supervisor](../intelligence/src/intelligence/messaging/worker_supervisor.py) reuses one connection and polls again immediately after accepted work. An idle poll waits one second. Connection errors close the failed session and back off exponentially from one to 30 seconds. A new session starts with a fresh claim. A lost finish acknowledgement never triggers a blind resend.
- SIGINT or SIGTERM stops new polling and interrupts idle waits. The current cycle gets 15 seconds to drain. Then the supervisor requests cooperative cancellation and closes the connection. A subsequent worker can reclaim an unfinished job after lease expiry. These process settings are separate from the database retry policy.
- Unexpected programming errors propagate. A deployment supervisor must restart a dead process. Keep the isolated decoder disabled outside disposable tests.

See the [lifecycle tests](../intelligence/tests/messaging/test_worker_supervisor.py) for reconnect, idle shutdown, graceful drain and cancellation. Run `sh intelligence/verify.sh` and the offline delivery test above. To disable polling stop the foreground worker and leave durable jobs intact.

## Wire rules

One compact UTF-8 JSON object per delivery. No BOM, repeated keys, whitespace outside strings or alternate escape spellings. Use JSON.stringify or the Python encoder with unescaped Unicode. Preserve bytes through transport. Structural schema is generated from Zod. Both validators additionally enforce the delivery binding, channel, Unicode and document invariants. Python uses the standard library and an independent validator. Keep parity fixtures for every change.

- Job requires a storage key and an image or PDF format hint. Verify actual bytes separately. Never include paths, owners or credentials.
- Result includes engine version tag, optional layout and account hints, page extent, known missing page numbers and ordered rows. Use one-based pages and zero-based row order within a result. An empty gap list cannot establish completeness. The box is left, top, right, bottom in ten-thousandths of page size. Confidence is optional in basis points and is engine-specific. Preserve printed strings including FX and balance context. Missing description, amount, date or direction heading requires a corresponding issue. Interpret in normalization. Preserve repeated observations.
- Errors use fixed codes. Never send diagnostic text. At adapter ingress cap frames before buffering. Current defensive protocol ceilings are 1 MiB, 500 page positions, 1,000 rows, 512 UTF-16 units per field and eight issues per row. Reject entire oversized messages without truncation. These ceilings do not authorize decoder resource budgets.
- Reject unknown keys and versions. For a breaking change introduce a new schema, support both readers first, switch writers after compatibility checks, drain old jobs before removing the old reader. Retain the previous reader on rollback. No silent downgrade. Initial upgrade tests simulate an earlier v1 peer with frozen messages. No older deployed worker exists.

## Verification

Run the following from the repository root with Node from .nvmrc and uv 0.13.13 with Python 3.13. Regenerate the schema only after reviewing compatibility.

```sh
node --input-type=module -e "import {wireSchema} from './backend/src/extraction/extraction.contract.ts';console.log(JSON.stringify(wireSchema))" > shared/schemas/extraction-v1.schema.json
./node_modules/.bin/prettier --write shared/schemas/extraction-v1.schema.json
./node_modules/.bin/vitest run backend/tests/extraction/extraction.test.ts integration/contracts
npm run verify
```

The [shared suite](../integration/contracts/extraction.test.ts) invokes a [Python peer](../intelligence/tests/messaging/extraction_peer.py). The codec uses the Python standard library. The PostgreSQL adapter uses Psycopg. Production containment, retention cleanup and independent coordinate comparisons remain pending.

## Worker organization

The [worker supervisor](../intelligence/src/intelligence/messaging/worker_supervisor.py) calls `poll_for_jobs`. Each `JobManager.process_next_job` handles one claim through the [JobQueue](../intelligence/src/intelligence/messaging/job_queue.py) interface. `PostgresJobQueue` maps `renew_lease` and `settle_attempt` to the existing database functions `delivery.renew` and `delivery.finish`. A settlement without a reply requests a retry. The frame codec checks byte limits and channel direction and normalizes failures to a safe error. The extraction application validator checks job identity, fields, page coordinates and gaps. It performs no I/O. Call the codec for untrusted bytes.

Both `OCREngine` and `PDFExtractor` return [ExtractedTextRegion](../intelligence/src/intelligence/extraction/domain/extracted_text_region.py) evidence. The source store requires a [JobClaim](../intelligence/src/intelligence/messaging/job_claim.py). Each class lives in its own module. Tests mirror these boundaries under intelligence/tests. Run `sh intelligence/verify.sh` for worker checks and `npm run test:integration` for cross-runtime compatibility.

See the [synthetic answer key](synthetic-fixtures.md) for offline evaluation and its limitations.

## V2.1.5 · Offline containment rehearsal

The [source adapter](../intelligence/src/intelligence/extraction/infrastructure/local_source_store.py) opens a direct child of a configured private owner directory. Only the restricted manager sees the key, source handle and database connection. The [isolated decoder](../intelligence/src/intelligence/extraction/application/isolated_decoder.py) closes the file before sending a bounded snapshot on stdin. The [Podman adapter](../intelligence/src/intelligence/extraction/infrastructure/podman_decoder.py) receives no job-supplied command, arguments or mounts. Only a canonical reply body crosses stdout. The manager attaches identity, validates the complete frame and discards late results. No document contents in logs or command arguments.

The synthetic probe uses local BusyBox 1.37.0, GPLv2, docker.io/library/busybox, Linux arm64, image ID ad4f11f7c85f87c0a6d6c0fe492ad53f9cdcff6e8c88b881360c70eff701c67b, manifest digest sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec. Tested with rootless Podman 6.2.1 and cgroup v2. No image, model, decoder library or binary ships here. No model hashes apply. Review licensing, corresponding source obligations and provenance before any distribution. Never pull an image at runtime.

Run only on a trusted, isolated rootless test engine with that image already present. From the project root with the usual PostgreSQL and Node paths configured, run

```sh
podman info --format '{{.Host.Security.Rootless}}'
(cd intelligence && uv run --locked --no-build pytest -q tests/extraction/podman_rehearsal.py)
CC_TEST_PODMAN=1 ./node_modules/.bin/vitest run integration/contracts/delivery.test.ts
```

Confirm rootless mode before the tests. The [probe](../intelligence/tests/extraction/podman_rehearsal.py) checks Linux interfaces and routes, a planted credential, runtime secrets, sibling access, read-only storage, capabilities and cgroups. The offline delivery test uses a synthetic five-byte PDF prefix. It proves transport only. The database permission tests separately deny manager reads of ledger and job tables.

- Trial ceilings per serial worker are one active container, 12 MiB input, 1 MiB reply including envelope, one CPU, eight tasks, 512 MiB total decoder memory, no swap and eight seconds including launch. Process overhead consumes part of both time and memory. A named removal gets three seconds. Unconfirmed removal stops polling. The runtime timeout and automatic removal backstop client loss. Investigate any remaining cc-decode- containers before restarting.
- The [raster budget](../intelligence/src/intelligence/extraction/domain/decode_budget.py) allows 500 pages, 16 million cumulative pixels and 64 million bytes per padded RGBA render. Unit tests cover arithmetic only. Wire it inside the future decoder before allocation and verify native memory behavior with representative files.
- These are provisional synthetic limits. Require independent security review before real documents. A manager controlling a shared engine could access unrelated workloads. Use a dedicated restricted launcher and read-only owner storage before deployment. Recheck engine defaults, credential mounts, aggregate resource budgets, crash cleanup and target platform controls. Only this local engine was exercised.
- Roll back by omitting the opt-in test setting and removing the adapter wiring. No migration or persistent worker was added.

## V2.1.7 · Digital PDF evidence

The [text port](../intelligence/src/intelligence/extraction/ports/pdf_extractor.py) reads a seekable, verified binary snapshot. The [pdfplumber adapter](../intelligence/src/intelligence/extraction/infrastructure/pdfplumber_extractor.py) parses the whole document once via `extract`. Use the returned tuple for multi-page access. Individual `page_count` and `regions` calls revalidate the document. The caller owns the stream. [Rendering](../intelligence/src/intelligence/extraction/ports/pdf_renderer.py) remains a separate capability. No intake handler or live worker selects this adapter.

Each page retains its one-based physical index, display dimensions in PDF points, rotation, word boxes and ruled table cells in top-left 0–10,000 units. Headers, balances, periods, table columns and footers stay as positioned words on every occurrence. Borderless layouts need later row inference. Zero-size unresolved glyphs are retained separately. Image-bearing and empty pages are conservatively flagged for follow-up. These flags can include decorative images. No OCR or financial reconstruction runs here.

[Printed pagination](../intelligence/src/intelligence/extraction/domain/pdf_pagination.py) looks for explicit Page n of m, Page n sur m or Page n / m controls in the outer fifths. A sequence of 1 and 3 of 3 reports gap 2. Missing, inconsistent, reversed or duplicate controls prevent a completeness claim. Complete numbering alone cannot prove complete transaction evidence.

The [application configuration](../intelligence/src/intelligence/config/app_config.py) limits inputs to 12 MiB, 500 physical pages, 50,000 words and 10,000 ruled cells per document, and 256 candidate edges per page. The latter three are provisional engineering limits. Individual words retain the 512 UTF-16-unit ceiling. Protected documents, malformed envelopes and detected actions, forms, names trees and annotations are refused. No password collection or repair. Broad exclusions can reject benign files. Parsing can allocate before these checks and these controls cannot certify hostile input safety. Require isolated resource enforcement and independent review before connecting intake.

Run `sh intelligence/verify.sh` for the synthetic cases. [Adapter regressions](../intelligence/tests/extraction/test_digital_pdf.py) use the engineering corpus and an invented two-column grid. Keep the reserved card statement separate from tuning. The pdf group pins pdfplumber 0.11.9 and pypdfium2 5.13.0. PDFium supplies text and character boxes but replacing pdfplumber also requires word grouping and table geometry. Remove the group only with its adapter and verification wiring or a verified substitute.

## V2.1.8 · Scanned and mixed PDFs

[MixedPDFExtractor](../intelligence/src/intelligence/extraction/application/mixed_pdf_extractor.py) reads one verified snapshot per attempt. Digital pages keep their original reading order. [PDFiumRenderer](../intelligence/src/intelligence/extraction/infrastructure/pdfium_renderer.py) renders one enclosing crop for image tiles, or the whole page when both words and images are absent. At two pixels per point the existing 16 million pixel budget applies across the entire attempt. The renderer reserves pixels and stride bytes before allocating the bitmap. It closes native handles before the injected screenshot OCR engine reads the PNG.

[Page reconciliation](../intelligence/src/intelligence/extraction/application/page_reconciliation.py) maps readings to page coordinates. Within image areas the visible OCR line owns the observation. An embedded word whose centre falls inside the line becomes supporting evidence. Differences beyond whitespace trigger a conflict. Equal charges at different positions remain separate. The original page retains all digital evidence. Unmatched hidden words and unreadable image areas require review. Empty OCR never certifies a hidden layer. Printed page gaps remain explicit.

The combined 50,000 reading limit includes hidden words and OCR responses. A provisional ceiling of one million candidate comparisons per page bounds nested searches. Centre matching can miss displaced layers or assign ambiguous words to the first overlapping line. Decorative images can trigger review. Large scans can exhaust the document budget. This stage does not infer transactions or prove financial completeness.

The progress callback receives completed and total page counts. An exception discards the attempt. Retry from page one. [Regression tests](../intelligence/tests/extraction/test_mixed_pdf.py) use synthetic inputs and controlled OCR responses, including interruption on page 19 of 20. Run `sh intelligence/verify.sh`. The separate offline ONNX exercise uses only pinned synthetic crops. Intake remains disabled pending independent review and resource enforcement.

## V2.1.9 · Financial layout recognition

[recognize_page](../intelligence/src/intelligence/financial_layout/recognition.py) accepts the physical page number and positioned regions from the PDF or screenshot path. Pass unreadable areas or unverified words through the unreadable flag. Retain document pagination independently. A recognized page cannot clear a missing printed page. The result stays in memory. No worker or intake route invokes it.

[Geometry](../intelligence/src/intelligence/financial_layout/geometry.py) groups nearby baselines from top to bottom. [Heading rules](../intelligence/src/intelligence/financial_layout/headings.py) locate English and French column cues. Titles can suggest a versioned RBC mobile, chequing, savings or card profile. These rules only identify title and account cues. They have no authority over money or ownership. Unknown sources use generic-v1. Conflicting hints trigger review.

[Money columns](../intelligence/src/intelligence/financial_layout/money_columns.py) separate printed amounts from balances. Repeated horizontal positions support unlabelled layouts. Date groups end at section boundaries. Nearby wrapped text expands the observation box and FX stays separate. Rows retain physical order and printed tokens, including repeated purchases. A clipped sign, missing year or conflicting evidence produces an incomplete result. A page without credible observations yields no_rows unless unreadable evidence remains.

[Focused tests](../intelligence/tests/financial_layout/test_recognition.py) run with sh intelligence/verify.sh. The synthetic examples exercise separate word and line boxes. Merged columns, displaced headings, other languages and irregular spacing can defeat these heuristics. Missing status remains unknown. Independent QA should challenge these boundaries before integration. The V2.1.10 consumer accepts validated wire replies. Financial normalization belongs to V2.2.

## V2.1.10 · Atomic publication

[Migration 14](../backend/src/infrastructure/database/migrations/document-results.migration.ts) separates the ordered document draft from the transport reply. One owner and slot identify a draft. Preserve equal observations at different positions, missing page numbers, printed fields, issues, engine and optional hints. Transport identifiers stay on the receipt. Existing validated V13 results become drafts and validated error frames become failures. Ready work remains available.

The [consumer](../backend/src/job-processing/result-consumer.service.ts) checks the strict versioned codec against the locked job, slot and attempt in the owner database session. The worker lease is checked at finish. A ready reply survives a stopped API. The [repository](../backend/src/job-processing/job.repository.ts) writes the draft and checks the database clock again at settlement. If the batch has expired it rolls back the draft before marking failure. Other exceptions roll back the entire attempt. Terminal transitions clear the queue payload, including cancellation and quarantine. A lost commit acknowledgement can be retried without duplicating rows. No ledger event is created.

[Migration 15](../backend/src/infrastructure/database/migrations/source-disposal.migration.ts) separates original withdrawal from the lifetime of the draft. See [intake](intake.md) for access and cleanup. Run `./node_modules/.bin/vitest run backend/tests/job-processing backend/tests/document-intake integration/contracts/delivery.test.ts` on disposable PostgreSQL. The synthetic path retains no intermediate render files or raw OCR dump. Terminal cleanup removes the logical reply. Physical database history, external backups and secure memory erasure are outside these tests. No automatic OCR activation, production migration or deployment.

## Synthetic document handoff

[Document projection](../intelligence/src/intelligence/messaging/document_reply.py) takes ordered page layouts and optional printed pagination. It emits a v1 body. The manager supplies delivery identity and validates the complete frame. Reliable missing pages remain gaps. Uncertain pagination retains physical positions and a layout warning. Empty results distinguish unreadable content from no rows. Page, row and encoded frame limits reject the document without truncation.

Keep repeated purchases, source boxes and printed tokens. A missing heading raises a direction issue even if the sign is visible. Missing status, absent or non-CAD currency and conflicting accounts remain explicit. V1 carries flags and selected observations. It cannot transport every competing reading. Downstream review must preserve uncertainty and avoid assuming a posted transaction or a complete statement.

The [five-file test](../integration/contracts/document-handoff.test.ts) uses a [test-only Python peer](../intelligence/tests/messaging/pdf_peer.py) that accepts only four pinned digital PDFs. It exercises local PostgreSQL delivery, refusal, draft persistence and financial invariance. Run `./node_modules/.bin/vitest run integration/contracts/document-handoff.test.ts` with the integration prerequisites and the locked Python PDF group. Run `sh intelligence/verify.sh` for the module checks. OCR stays outside intake. This rehearsal supplies no production decoder containment or financial approval.

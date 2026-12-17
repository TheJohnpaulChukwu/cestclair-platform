# Extraction messages v1

[Synthetic intake](intake.md) can persist receipts and queued work when explicitly configured. No decoding or financial writes are enabled. [TypeScript boundary](../backend/src/extraction.ts) · [Worker validation](../intelligence/src/intelligence/extraction/application/frame_validator.py) · [Wire codec](../intelligence/src/intelligence/messaging/frame_codec.py) · [Queue](../intelligence/src/intelligence/messaging/queue.py) · [OCR](../intelligence/src/intelligence/extraction/ports/ocr_engine.py) · [PDF](../intelligence/src/intelligence/extraction/ports/pdf_extractor.py) · [Source store](../intelligence/src/intelligence/extraction/ports/source_store.py) · [JSON Schema](../shared/schemas/extraction-v1.schema.json)

## Delivery

1. The opt-in authenticated intake checks owner, operation and file limits, stages bytes under an opaque key and atomically registers receipt and durable work. A client can leave after acknowledgement of all slots. Transfer, processing and review are separate states. A poll must never renew idle credentials.
2. Bind each delivery to trusted job, source and attempt IDs, each 32 lowercase hexadecimal characters. Materialize a fresh attempt on claim. Queue metadata determines the owner and lease. A matching token alone cannot prove current authority. The manager has queue-only privileges and read-only staging access. Pass only one open source into a decoder denied network and database access.
3. The decoder returns positioned text or rendered regions. OCR and PDF adapters use the same top-left page space. Preserve the original reading, disagreements and unknowns. Never infer an approval or merge from confidence. Publish a complete document or a safe error. An interrupted PDF restarts at page one.
4. Store the reply durably before finishing a claim. A consumer rechecks cancellation, expiry and ownership under lock before committing evidence and status once. Acknowledge after commit. Quarantine incompatible versions without logging payloads. Cancellation invalidates an unfinished attempt. Stale results cannot replace a newer one. No lock spans decoding.
5. The exclusive cutoff for successful originals is the earlier of source review completion and 168 elapsed hours from first intake. Retry cannot extend it. Purge scratch per attempt and delete cancelled or terminally failed sources promptly. On restart, deny expired access, retry deletion and resume only valid unexpired work. Intake enforces the hard cutoff for new receipts. Active deletion, review closure and independent verification are pending.

## Wire rules

One compact UTF-8 JSON object per delivery. No BOM, repeated keys, whitespace outside strings or alternate escape spellings. Use JSON.stringify or the Python encoder with unescaped Unicode. Preserve bytes through transport. Structural schema is generated from Zod. Both validators additionally enforce the delivery binding, channel, Unicode and document invariants. Python uses the standard library and an independent validator. Keep parity fixtures for every change.

- Job requires a storage key and an image or PDF format hint. Verify actual bytes separately. Never include paths, owners or credentials.
- Result includes engine version tag, optional layout and account hints, page extent, known missing page numbers and ordered rows. Use one-based pages and zero-based row order within a result. An empty gap list cannot establish completeness. The box is left, top, right, bottom in ten-thousandths of page size. Confidence is optional in basis points and is engine-specific. Preserve printed strings including FX and balance context. Missing description, amount, date or direction heading requires a corresponding issue. Interpret in normalization. Preserve repeated observations.
- Errors use fixed codes. Never send diagnostic text. At adapter ingress cap frames before buffering. Current defensive protocol ceilings are 1 MiB, 500 page positions, 1,000 rows, 512 UTF-16 units per field and eight issues per row. Reject entire oversized messages without truncation. These ceilings do not authorize decoder resource budgets.
- Reject unknown keys and versions. For a breaking change introduce a new schema, support both readers first, switch writers after compatibility checks, drain old jobs before removing the old reader. Retain the previous reader on rollback. No silent downgrade. Initial upgrade tests simulate an earlier v1 peer with frozen messages. No older deployed worker exists.

## Verification

Run the following from the repository root with Node from .nvmrc and uv 0.13.13 with Python 3.13. Regenerate the schema only after reviewing compatibility.

```sh
node --input-type=module -e "import {wireSchema} from './backend/src/extraction.ts';console.log(JSON.stringify(wireSchema))" > shared/schemas/extraction-v1.schema.json
./node_modules/.bin/prettier --write shared/schemas/extraction-v1.schema.json
./node_modules/.bin/vitest run backend/tests/extraction.test.ts integration/contracts
npm run verify
```

The [shared suite](../integration/contracts/extraction.test.ts) invokes a [Python peer](../intelligence/tests/messaging/extraction_peer.py). Python needs no runtime dependency outside the standard library for this slice. Future adapter conformance requires fault injection for lease loss, duplicate delivery, cleanup failure, unsupported inputs, bounded output and independent coordinate comparisons.

## Worker organization

The messaging package owns claim metadata, the queue interface and canonical JSON encoding. The frame codec checks byte limits and channel direction and normalizes failures to a safe error. The extraction application validator checks job identity, fields, page coordinates and gaps. It performs no I/O. Call the codec for untrusted bytes.

The extraction domain owns Region. The OCR and PDF ports return this same evidence type. The source store requires a Claim. Each class lives in its own module. Tests mirror these boundaries under intelligence/tests. Run `sh intelligence/verify.sh` for worker checks and `npm run test:integration` for cross-runtime compatibility.

See the [synthetic answer key](synthetic-fixtures.md) for offline evaluation and its limitations.

# P1 · Logical schema and invariants

Proposed relational contract. Every business record belongs to one owner, including indirect ownership through enforced parent keys. Use opaque stable IDs, UTC audit instants, local ISO transaction dates and integer cents. Index owner plus relevant date, revision and unresolved status. No SQL or migrations have been run.

| Record | Essential fields and relationships | Enforced invariant |
|---|---|---|
| Owner, session | password hash, session token digest, expiry, revocation | No plaintext secret storage |
| Account, card anchor | type, limit, cutoff, balance, included pending IDs, coverage | Unknown account is nullable. No implicit zero anchor |
| Ledger event | ID, kind, amount, currency, effective/posted dates, account, merchant, category, status, source, revision | One financial effect per event. References cannot cross owners |
| Observation | source fingerprint, locator, batch, linked event, status | Many observations may refer to one event |
| Event link | original, related event, relationship | Explicit refund, counterpart, correction and reversal links |
| Category and template | stable ID, name, kind, version, lines, active flag, default history | Unique line per target per version. Income and expenses independent |
| Month and plan version | year-month, state, template IDs, label and amount snapshots, goal target, revision | Unique owner/month. Snapshot immutable. Latest pointer changes atomically |
| Reallocation | plan, donor, recipient, amount, approval | Positive, distinct categories, sum of deltas zero |
| Goal and allocation | target, opening anchor, deadline, planned contribution, transfer, allocated amount | Sum allocated never exceeds transfer. Withdrawals use explicit direction |
| Batch and candidate | key, fingerprint, position, normalized proposal, reasons, revision, resolution, resulting event | Resolved candidate cannot be posted twice |
| Merchant evidence | context, category, confirmed correction, version, active flag | Reversed evidence excluded |
| Operation receipt | owner, operation ID, route, canonical payload hash, result IDs, committed revision | One key per owner. Changed request cannot reuse key |
| Audit event | actor, time, command, entity ID, before/after, reason, affected months | Append-only in app. Undo is compensating history |
| Review, notice, consent | versioned close snapshot, alert key, approved provider and field scope | Reopen never erases prior reviews. Expired consent cannot authorize inference |

## Approval transaction

Authenticate and validate request. Begin write transaction. Lock the owner row for update before evaluating matches, including newly inserted rows. Check receipt before current revisions so a successful retry returns its original result even after a later edit. Reject changed payloads with the same key. Re-read batch, candidates, matched records and month states. Recompute effects and reject changed previews. Insert or link events, update decisions, increment revisions, append audit and receipt in the same commit. A fault before commit leaves the ledger unchanged. After a lost response replay the same operation. Return a fresh read if the receipt describes an older state.

Migration files are ordered by version and coherent change. Record checksum and application time. Reject changed applied files. Use PostgreSQL foreign keys and unique owner-scoped receipts. Parse BIGINT cents without precision loss and check the safe JSON integer range before conversion. Verify clean and prior-version upgrades against disposable PostgreSQL clusters. Never inherit an external connection target. Test helpers must reject a path outside their own freshly created temporary directory, including symlink escapes. Never reset a real ledger.

# P1 · API contract outline

All routes use /api/v1. JSON except multipart image uploads and CSV downloads. Server resolves owner from the session. No client-supplied ownership. Use strict request and response schemas, ISO calendar dates and amountCents integers. Unknown write fields fail. Paginate lists by stable date and ID with opaque cursors. Return full-filter totals separately from page totals.

| Method and relative path | Request | Result |
|---|---|---|
| POST /session, DELETE /session | credentials at login, protected logout | HttpOnly session, then revocation |
| GET /health | none | Minimal release status without ledger values |
| GET /months/{month} | YYYY-MM | Coverage, plan status, metrics, revision and links. Reading alone need not create a plan |
| GET /transactions, GET /export.csv | month, optional filters | Rows or safe CSV reflecting selection |
| POST /transactions, PATCH /transactions/{id} | kind, date, merchant, amountCents, status, optional account and category | Acknowledged event, revision, affected months |
| POST /transactions/{id}/reverse, POST /operations/{id}/undo | target revision and reason | Compensating change or dependency conflict |
| POST /imports, GET /imports/{id} | images or text, optional account hints | 202 with batch ID, then progress, candidates and preview |
| PATCH /imports/{id}/candidates/{row} | correction, resolution, optional match ID | Updated proposal and preview revision |
| POST /imports/{id}/approve | selected IDs, expected preview revision | Accepted, merged, skipped, unresolved counts and month deltas |
| GET, POST, PATCH, DELETE /profiles, /categories, /goals, /accounts | collection for list/create, ID suffix for item operations | Validated resource or retained history via retirement |
| POST /months/{month}/apply, /reallocate, /close, /reopen | selection or transfer, reason and expected revision | Updated plan or review version |
| GET /audit, /insights, /notifications, /rules | filters | Owner-scoped pages with supporting references |
| PATCH /rules/{id}, /notifications/{id} | disposition | Revised rule or notice |
| POST /consents, DELETE /consents/{id} | explicit scope or revocation | Consent receipt |

Financial writes require Idempotency-Key. Edits require expectedRevision. A transport timeout retries the same request and key. A changed user decision uses a new key. Errors carry code, message, safe field details, requestId, retryable and currentRevision if authorized. Use 401 for missing session, 403 for denied operation, 404 for absent or invisible records, 409 for stale version, key reuse or closed month, 413 for size, 422 for invalid input, 429 for throttling and 503 for temporary failure. Never auto-retry a conflict against a newer revision.

Example approval for a preview revision of 7 selecting rows A and B. Return approved 2, unresolved 2, December spending delta +2000 cents, January +3500 cents, receipt ID and current ledger revision. Replaying the response must replace displayed state or refetch. Never increment the browser total twice.

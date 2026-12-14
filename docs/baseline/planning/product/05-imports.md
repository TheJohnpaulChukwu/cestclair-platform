# 05 · Ingestion and reconciliation

A batch contains images, pasted text or manual entries. PNG and JPEG first. Validate signatures, dimensions and decoded size before OCR. Proposed trial limits are 10 images, 12 MiB each, 24 megapixels each, one decode at a time. Give a reason per failure. An unsupported HEIC can be replaced with PNG/JPEG or pasted text. Never silently crop a statement.

## Candidate lifecycle

1. Assign an owner-scoped batch key and fingerprint each source. Recognize a retried request before creating new candidates. Keep a row locator for explanations. Deduplicate repeated file selections without discarding two identical lines within one image.
2. Read local text with bounding boxes. Associate date headers with rows, join wrapped merchant names, reject headers, running balances and credit limits. Validate both amounts and signs. A date, amount, direction or currency ambiguity blocks approval.
3. Preserve original merchant, normalized label, original/posted dates, status, proposed kind and category, optional account, evidence codes and confidence reasons. Keep only necessary structured evidence after review. Missing account alone can be acceptable. A missing category requires review for a purchase.
4. Compare within the batch and against the current ledger using account compatibility, merchant, amount, date and status. An exact retry of an operation differs from a likely repeat purchase. Similarity alone never deletes a row. A changed pending amount, ambiguous account or uncertain transfer blocks automatic matching.
5. Review supports correct, keep both, merge with named existing row, skip and defer. Preview the effect per month. Recompute after any correction. Persist review drafts server-side. Only explicitly approved ready rows can affect totals.
6. Recheck candidate and ledger revisions on approval. If the preview changed, return a refreshed comparison before posting. Commit all selected rows, links, receipt and audit together or none. Unselected exceptions remain. Undo previews dependent edits. Refuse destructive rollback of newer changes and offer explicit corrections.

Example — a posted card debit plus its previously approved pending row is one expense. Two $12 purchases at the same café are separate if the owner confirms both. An issuer page and chequing page showing opposite sides of one $500 card payment are one repayment with zero spending.

For CSV, select exactly one year-month and include stable ID, ISO dates, merchant, type, status, account, category and decimal CAD amount. Quote CSV fields and neutralize spreadsheet formula prefixes in untrusted text. Exclude raw OCR, credentials, private drafts and hidden audit metadata.

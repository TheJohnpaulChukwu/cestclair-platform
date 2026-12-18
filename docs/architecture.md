# Implemented architecture and API

This guide covers the synthetic V1 workspace. For each revision the registered [routes](../backend/src/app.ts), [session handler](../backend/src/access/session.routes.ts), [request schemas](../shared/contracts) and [ordered migrations](../backend/src/infrastructure/database/schema.migrations.ts) define the executable contract. Change those and this explanation together. The historical [specification snapshot](baseline-v2.md) includes proposals and cannot establish route availability.

## Reviewing the backend

Start with [app.ts](../backend/src/app.ts) for registration order. Under `backend/src`, the folder identifies the capability and the filename identifies the responsibility. Matching tests live under `backend/tests`.

| Area                                                                                  | Review here                                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [access](../backend/src/access/session.routes.ts)                                     | Origin, authentication, session expiry and owner checks            |
| [ledger](../backend/src/ledger/ledger.routes.ts)                                      | Manual transactions, edits, receipt lookup and recovery            |
| [financial-planning](../backend/src/financial-planning/financial-planning.service.ts) | Budgets, income profiles, goals, allocations and monthly snapshots |
| [document-intake](../backend/src/document-intake/batch.routes.ts)                     | Reservations, uploads and interrupted transfers                    |
| [job-processing](../backend/src/job-processing/result-consumer.service.ts)            | Cancellation, validation and publication of worker replies         |
| [extraction](../backend/src/extraction/extraction.contract.ts)                        | Wire contracts, encoding and retention policy                      |
| [infrastructure](../backend/src/infrastructure/database/schema.migrations.ts)         | Migrations, database transaction helpers and local storage         |
| [common](../backend/src/common/operation-key.repository.ts)                           | Owner-wide operation keys and controlled refusals                  |

For an upload review, follow the [HTTP handler](../backend/src/document-intake/batch.routes.ts) into the [document service](../backend/src/document-intake/document.service.ts). It checks the slot and session before the [document repository](../backend/src/document-intake/document.repository.ts) records a receipt. Review the [recovery tests](../backend/tests/document-intake/intake.test.ts) alongside it. The public path remains `/api/v1/imports`.

The [structure checks](../integration/repository/structure.test.ts) flag ambiguous backend paths, direct database calls in route files and circular local imports. Reviewers still assess whether a name accurately describes the work.

## Database resources and application settings

| Application                                                           | Settings and ownership                                                                                                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Backend](../backend/src/config/app.config.ts)                        | The [pool settings](../backend/src/infrastructure/database/database.config.ts) cap each trusted identity at four connections. The 16 KiB manual body limit and 60-second upload timer stay independent. |
| [Frontend](../frontend/src/config/app.config.ts)                      | Public same-origin API prefix, nine-second request timeout and one-minute passive session checks. No database access.                                                                                   |
| [Intelligence](../intelligence/src/intelligence/config/app_config.py) | One dedicated autocommit connection per serial worker. Five-second connect and statement limits. Polling, reconnect and shutdown settings are local. Database policy still determines job retry timing. |

These are typed source defaults. Rebuild the browser and restart the affected process to apply changes. Supply private connection details at startup. Never put them in the browser bundle. The [rehearsal fixture](../backend/tests/support/ledger-test-environment.ts) owns its pools. It passes them to Fastify and ledger services and drains them when the rehearsal finishes. Closing a Fastify instance alone does not close a borrowed pool.

The [connection manager](../backend/src/infrastructure/database/connection.manager.ts) handles checkout and release. Single statements can use the injected pool directly. The [ledger transaction manager](../backend/src/infrastructure/database/ledger-transaction.manager.ts) preserves read isolation, 500 ms lock timeout, two-second statement timeout and a five-second overall deadline. It permits one confirmed transient retry. A lost commit reply stays uncertain. The [standard manager](../backend/src/infrastructure/database/transaction.manager.ts) allows five seconds per statement and a 75-second PostgreSQL transaction for streaming and queue work. A failed commit discards the connection. Privileged migrations use a separate client.

The [Python connection manager](../intelligence/src/intelligence/infrastructure/database/connection_manager.py) closes on exit and converts operational failures into a safe reconnect signal. The worker supervisor owns backoff. No transaction spans decoding.

Budget the maximum number of simultaneously open pools across identities and replicas, including overlapping restarts. Four connections per pool plus one per worker must leave headroom for migrations and operations. For example, five pools and ten workers can use 30 connections before that reserve. This estimate does not allocate resources on a live server.

## A save from screen to receipt

1. [Workspace](../frontend/src/Workspace.tsx) and [entry form](../frontend/src/EntryForm.tsx) collect the user's decision. A changed label alone cannot confirm a replacement category. The browser talks to Fastify over the same origin.
2. The server supplies the authenticated owner's database context. [LedgerService](../backend/src/ledger/ledger.service.ts) validates commands and selects the read or write transaction policy. A consistent snapshot keeps the displayed rows, plans and totals together.
3. [Posting](../backend/src/ledger/posting.service.ts) checks the owner's current state and prior receipts. [Operations](../backend/src/common/operation-key.repository.ts) prevents a command key being reused for a different purpose. [Financial planning](../backend/src/financial-planning/financial-planning.service.ts) handles plan changes from [FinancialPlanningSettings](../frontend/src/FinancialPlanningSettings.tsx) and other clients. The existing POST /api/v1/plans endpoint and plans response field remain stable. Native PostgreSQL persists events, revisions, history and receipts.
4. A successful reply acknowledges the original intent. A missing reply leaves the outcome uncertain. Consult the receipt and resolve the original key before considering a new command. The [intent playbook](intent-preservation.md) defines the regression cases.

### Reading the contracts

The [transaction contract](../shared/contracts/manual-transactions.ts) separates a requested change (`ManualTransactionCommand`), its historical acknowledgement (`TransactionReceipt`) and the current workspace (`LedgerSnapshot`). Use `getOperationReceipt` to look up a past result. Use `confirmOrCancelOperation` only when resolving an uncertain outcome. It can block a delayed write. [LedgerFailureMonitor](../backend/src/ledger/ledger-failure.monitor.ts) groups failures without storing transaction details.

The owner repository reads `ledgerRevision` and `workspaceRevision`. The HTTP contract and database retain `l` and `r` respectively. [Currency helpers](../frontend/src/currency.ts) convert between form text and CAD cents. The [browser journeys](../integration/e2e/workspace-journeys.mjs) exercise recovery, approvals and stale edits.

## Current HTTP surface

All paths below are relative to `/api/v1`. Only the health route is installed when the application is constructed without access configuration.

| Method            | Path                       | Effect                                                                                                |
| ----------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET               | `/health`                  | Minimal liveness response                                                                             |
| POST, GET, DELETE | `/session`                 | Authenticate, inspect or revoke the current session                                                   |
| GET               | `/transactions`            | Read workspace rows, totals, plans and revisions                                                      |
| POST              | `/transactions`            | Submit a validated [manual command](../shared/contracts/manual-transactions.ts) for add, edit or undo |
| POST              | `/plans`                   | Apply a [plan command](../shared/contracts/financial-planning.ts)                                     |
| GET               | `/operations/:key`         | Look up a transaction receipt. Absence at read time does not cancel a write                           |
| POST              | `/operations/:key/resolve` | Resolve a transaction key under lock. An unused key can be cancelled, preventing delayed submission   |

Send the command key in the validated request body for transaction and plan writes. Do not assume a separate idempotency header supplies it. A conflict calls for review of the current state. The client must preserve the draft through that review. The separate study page uses synthetic in-memory interactions. Its upload and review screens do not establish import endpoints.

## Compatibility for local rehearsal

Upgrade the synthetic schema explicitly before using this client. Version 8 reserves operation identifiers per owner across routes. Historical overlaps preserve their original receipts and require separate review. Version 9 attaches unambiguous monthly category references. Ambiguous and unmapped rows remain unbudgeted. Review them in Transactions and explicitly save the appropriate current category. Existing audit labels are retained.

A new allowance approval or savings split requires the ledger and dependency versions `basis.l` and `basis.r` from the displayed snapshot alongside the plan revision. A conflict requires a fresh review. Post the original request unchanged to replay a receipt. Re-read totals after confirmation. Drafts are in-memory only. Use a consistent HTTPS origin with browser storage and Web Locks available.

### Explicit decisions in the synthetic workspace

For a new repayment, choose **Separate payment** only for a distinct payment. To record the other side, select the existing observation. Cancel a contested selection before choosing again. New add commands require either `payment: "independent"` with no link or `payment: "counterpart"` with `related` and `relatedRev`. Existing receipts remain replayable.

To release an active savings allocation, enter zero. A replacement must identify removed goals in `release`. Archived allocations stay protected. See the [engineering playbook](intent-preservation.md).

A new linked refund must send the purchase ID in `related` and its reviewed revision in `relatedRev`. If the purchase changes, keep the draft, cancel the selection and review the current purchase before reselecting. A standalone refund omits both fields. This check does not limit refund amounts.

### Effective month and category consent

For an add or category edit, send the effective transaction month (`planMonth`, YYYY-MM), reviewed `planRev` and stable `categoryId` (or explicit null for an unmatched label). Use the transaction date even when entering from a different month. A stale revision or inconsistent identity requires a fresh decision. When neither a snapshot nor effective defaults exist, a legacy command without those fields records an unassigned entry. Exact historical retries still return their original receipts.

The first posting with eligible defaults snapshots that month's budget and income within the same transaction. One operation advances the workspace once. Unavailable profiles remain provisional. An unchanged row cannot reassign a retired or unbudgeted entry. Use the explicit assignment action and Save to adopt a replacement bearing the same name.

After a category conflict in a new draft, editing the text updates the suggestion. Choose the original allowance, confirm the suggested destination or confirm an unmatched label as unassigned before submitting. Returning the text or date to an earlier value keeps the review pending.

## Extraction boundary

Schema 10 introduced opt-in [batch intake](intake.md). Schema 11 adds [durable delivery](extraction.md) between TypeScript and Python using PostgreSQL. The integration test runs a separate Python process with a synthetic decoder. Rehearsal starts neither uploads nor a worker.

## Verification boundaries

The frontend and backend are private npm workspaces with independent manifests, tests and builds. They share TypeScript contracts, the npm lockfile and baseline compiler and lint settings. Each workspace can be checked with the sibling manifest present and its source absent. Python owns its uv project, source and tests under intelligence. The server validates the versioned wire schema under shared/schemas. No application imports another application's implementation.

The integration directory owns browser journeys, repository checks and cross-runtime fixtures. The wire test launches a Python peer over standard input. The delivery test uses a disposable PostgreSQL 17 cluster with a private socket. Integration CI prepares the same native tools as the backend. This is test plumbing only. CI runs application checks, repository and cross-runtime checks, and four Chrome jobs in parallel. The backend job enforces the same per-file coverage thresholds for server and shared code. Browser jobs assign journeys by registration order and each runs its own build against fresh disposable databases. Require every job to pass. The 60-second target (90-second ceiling) measures elapsed time to the last job, with runner queue time reported separately. The Compose file describes disposable verification containers only.

Node jobs cache npm downloads using the lockfile. Every job still performs a clean install with lifecycle scripts disabled. The backend runs static checks and coverage on separate runners. Coverage and browser jobs prepare PostgreSQL 17 during npm setup. Both paths must succeed before testing. When native tools are absent, the Ubuntu 24.04 runner uses its PGDG signing key to fetch the PostgreSQL index and extract the server and client packages privately. Only initdb, postgres, pg_ctl and createdb are added to PATH. Missing verification keys or tools fail the job. Browser jobs run at most two independent journeys concurrently. Each journey still creates a fresh cluster. No databases, build outputs or test results are cached.

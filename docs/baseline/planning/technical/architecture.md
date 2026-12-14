# P1 · Application architecture

One Node.js service serves a React PWA and authenticated same-origin HTTP API. Native PostgreSQL 17 is authoritative under D22. One root npm package and lockfile. The application must build without the planning parent. Make the approved specification snapshot available inside the repository when M0 is authorized.

| Area | Owns | May depend on |
|---|---|---|
| frontend/src/app | Routing, theme, session boundary, private query clearing | Features and browser infrastructure |
| frontend/src/features | Overview, ledger, review, management, insights | Shared contracts, query client and UI components |
| shared/contracts | Runtime schemas, stable errors, serialized types | Zod, no server imports |
| backend/src/modules/ledger | Posting, reversals, matching, reconciliation | Financial rules, persistence transaction |
| budgeting and goals | Templates, snapshots, monthly allocations | Ledger read models |
| imports | Staging, candidate review and approval | OCR, model ports and ledger commands |
| intelligence | Classification and recurrence suggestions | Confirmed evidence and provider interfaces |
| analytics and reviews | Aggregates, close snapshots and notifications | Read projections and audited review commands |
| infrastructure | PostgreSQL, auth, local OCR, inference, logging | Adapters selected by composition root |

Prefer React Router, Vite, TanStack Query, Zod, Vitest, Testing Library, Playwright, ESLint and Prettier. Use Fastify and node-postgres (pg). Check exact versions together before locking. Decide chart and table dependencies against one real design slice. No separate message broker, hosted database, microservices or public hosting.

## Cross-device behavior

The API returns resource revision and aggregate ledger revision. Refresh on save and window focus. Cancel stale reads and ignore responses older than the visible revision. Preserve dirty drafts and show a comparison before replacing them. Use one checked-out PostgreSQL client per command and transaction. Lock the owner row before reading receipts or validating mutable dependencies. All competing financial commands must follow this order. Use a consistent snapshot for multi-query reads. Time-consuming model calls and OCR run outside write locks. Serialize review and approval with revision checks. Bound lock waits and whole-transaction retries for deadlocks or serialization failures, return a retryable error if contention persists.

Review drafts live on the server. A refresh restores the last acknowledged edit. Show unsaved edits explicitly. Never report an unacknowledged action as saved. Offline mode serves a shell and reconnect action only. Wait until active edits finish before activating a new PWA version.

## First vertical slice

Authenticate against an isolated test owner. Manually add a $20 Dec 31 dinner, display the category and total, reload in a second session, edit, reject a stale edit and undo. Then import the same shape through pasted text and synthetic images. Reuse exactly the same ledger command path. No live financial data is required.

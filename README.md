# C’est Clair

Contributors must follow the [engineering standard](docs/engineering-standard.md) and [review template](.github/pull_request_template.md).

V1 synthetic workspace for manual transactions, budgets and savings. Local rehearsal only. No live data or deployment.

## Rehearse December

After verification, run `npm run rehearse` with OpenSSL available. The launcher creates a fresh disposable PostgreSQL cluster and prints a loopback HTTPS address and a random one-run password. Use a disposable browser profile for the local self-signed certificate. Check the exact loopback address and port. Never install a trust root or override warnings on other sites. Do not share the terminal output.

Open two separate browser profiles. Confirm $1,240 remaining, add a $20 Dining purchase and refresh the other session for $1,220. Preview a $10 increase to Home and approve for December. Reload for $1,230. Edit a category in both sessions from the same revision. Only the first save should succeed. Inspect the history and undo with a reason. Try the same journeys by keyboard and in both themes.

Reload preserves state within the run. Ctrl+C stops the launcher and removes the temporary database. Each new run starts fresh. The launcher has no external listener, bank connection or production seed route. When recording a second observation of a card repayment, explicitly choose the original opposite account entry. Linked amounts cannot be edited separately. A competing match blocks the second draft. Check the records before changing the selection. No automatic import matching.

## Verify

Use Node 24 from .nvmrc, npm 11 and native PostgreSQL 17 tools on PATH. On Apple silicon with the standard Homebrew installation, run the following from the project root.

```sh
nvm use
export PATH="$(brew --prefix postgresql@17)/bin:$PATH"
npm ci --ignore-scripts
npm run verify
```

No running PostgreSQL service is needed. The package must have its catalog, time zone and library directories available. Run as an ordinary user in a clean shell without database environment variables. Each integration run initializes a fresh private directory, connects only over its local socket, and stops the test server before cleanup. Never supply live data. If shutdown fails, investigate the test directory before removing anything.

See the [roadmap](docs/baseline/docs/roadmap.md), [D22](docs/baseline/docs/decisions/0022-native-postgresql.md), [acceptance matrix](docs/baseline/planning/acceptance/10-acceptance.md) and [build log](BUILD_LOG.md). Preserve frozen versions and document replacements separately. The public repository starts from separately reviewed history. Keep original local history offline. Future pushes require explicit permission. No deployment job.

The [v2 specification map](docs/baseline-v2.md) documents corrections and source mapping.

## Verification boundaries

CI is configured for pull requests and main pushes with read-only permissions. It uses the same Node and npm versions as this local baseline and selects native PostgreSQL 17 tools. Use a clean install with dependency lifecycle scripts disabled. The optional macOS watcher is unnecessary for verification.

Use one installation for initdb, postgres, pg_ctl and createdb. For Homebrew check that the directories reported by pg_config --sharedir and pg_config --pkglibdir resolve after upgrades. Do not create a default cluster for tests. A failed shutdown reports the retained temporary path for investigation.

The coverage gate applies per backend and shared contract file. Minimums are 80% for statements, lines and functions and 60% for branches. The verification command builds the workspace, then launches synthetic browser regressions using the pinned Playwright Core dev dependency and an existing stable Google Chrome installation. Chrome and OpenSSL must be available on the runner. The tests use disposable browser contexts and isolated loopback HTTPS servers. No browser download runs during setup. Use `npm run test:browser` after a fresh build to repeat this step. Manual device rehearsal is separate. Schema coverage includes a seeded predecessor migration. Physical devices and independent acceptance remain separate checks.

## Synthetic overview study

With development dependencies installed, run `./node_modules/.bin/vite frontend --host 127.0.0.1 --port 5188` and visit [the local prototype](http://127.0.0.1:5188/prototype.html). The separate HTML entry is excluded from the normal production build. E reproduces the earlier overview, E1 emphasizes a short statement and E2 exposes the signed changes. Select Review, Ordinary or Repair in the study toolbar. Changes are local to the page and reset on reload. Upload stages a fixed synthetic example only. No real data, authentication, AI or durable financial operations.

## Compatibility for local rehearsal

Upgrade the synthetic schema explicitly before using this client. Version 8 reserves operation identifiers per owner across routes. Historical overlaps preserve their original receipts and require separate review. Version 9 attaches unambiguous monthly category references. Ambiguous and unmapped rows remain unbudgeted. Review them in Transactions and explicitly save the appropriate current category. Existing audit labels are retained.

A new allowance approval or savings split requires the ledger and dependency versions `basis.l` and `basis.r` from the displayed snapshot alongside the plan revision. A conflict requires a fresh review. Post the original request unchanged to replay a receipt. Re-read totals after confirmation. Drafts are in-memory only. Use a consistent HTTPS origin with browser storage and Web Locks available.

### Explicit decisions in the synthetic workspace

For a new repayment, choose **Separate payment** only for a distinct payment. To record the other side, select the existing observation. Cancel a contested selection before choosing again. New add commands require either `payment: "independent"` with no link or `payment: "counterpart"` with `related` and `relatedRev`. Existing receipts remain replayable.

To release an active savings allocation, enter zero. A replacement must identify removed goals in `release`. Archived allocations stay protected. See the [engineering playbook](docs/intent-preservation.md).

A new linked refund must send the purchase ID in `related` and its reviewed revision in `relatedRev`. If the purchase changes, keep the draft, cancel the selection and review the current purchase before reselecting. A standalone refund omits both fields. This check does not limit refund amounts.

### Effective month and category consent

For an add or category edit, send the effective transaction month (`planMonth`, YYYY-MM), reviewed `planRev` and stable `categoryId` (or explicit null for an unmatched label). Use the transaction date even when entering from a different month. A stale revision or inconsistent identity requires a fresh decision. When neither a snapshot nor effective defaults exist, a legacy command without those fields records an unassigned entry. Exact historical retries still return their original receipts.

The first posting with eligible defaults snapshots that month's budget and income within the same transaction. One operation advances the workspace once. Unavailable profiles remain provisional. An unchanged row cannot reassign a retired or unbudgeted entry. Use the explicit assignment action and Save to adopt a replacement bearing the same name.

After a category conflict in a new draft, editing the text updates the suggestion. Choose the original allowance, confirm the suggested destination or confirm an unmatched label as unassigned before submitting. Returning the text or date to an earlier value keeps the review pending.

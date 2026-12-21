# C’est Clair

[Implemented architecture, HTTP API and compatibility](docs/architecture.md) · [Build history](BUILD_LOG.md)

Contributors must follow the [engineering standard](docs/engineering-standard.md) and [review template](.github/pull_request_template.md).

V1 synthetic workspace for manual transactions, budgets and savings. Local rehearsal only. No live data or deployment.

## Rehearse December

After verification, run `npm run rehearse` with OpenSSL available. The launcher creates a fresh disposable PostgreSQL cluster and prints a loopback HTTPS address and a random one-run password. Use a disposable browser profile for the local self-signed certificate. Check the exact loopback address and port. Never install a trust root or override warnings on other sites. Do not share the terminal output.

Open two separate browser profiles. Confirm $1,240 remaining, add a $20 Dining purchase and refresh the other session for $1,220. Preview a $10 increase to Home and approve for December. Reload for $1,230. Edit a category in both sessions from the same revision. Only the first save should succeed. Inspect the history and undo with a reason. Try the same journeys by keyboard and in both themes.

Reload preserves state within the run. Ctrl+C stops the launcher and removes the temporary database. Each new run starts fresh. The launcher has no external listener, bank connection or production seed route. When recording a second observation of a card repayment, explicitly choose the original opposite account entry. Linked amounts cannot be edited separately. A competing match blocks the second draft. Check the records before changing the selection. No automatic import matching.

## Verify

Install uv 0.13.13 and run `uv sync --directory intelligence --group pdf --locked --no-build --python 3.13.18`. The verification suite includes the optional digital PDF group. The manager can run without that group. See [worker contracts](docs/extraction.md).

| Scope                                 | Run from repository root              |
| ------------------------------------- | ------------------------------------- |
| Browser application                   | `npm run verify --workspace frontend` |
| Server with disposable PostgreSQL 17  | `npm run verify --workspace backend`  |
| Python without Node                   | `sh intelligence/verify.sh`           |
| Repository and wire compatibility     | `npm run test:integration`            |
| All checks including browser journeys | `npm run verify`                      |

Use `npm ci --ignore-scripts --workspace frontend` or the equivalent for backend for an isolated install. The two npm workspaces share one lockfile. Run a full install before integration checks. Tests live with their application. Cross-runtime checks and HTTPS browser journeys live under integration. The optional `docker compose -f infrastructure/docker-compose.yml run --build --rm frontend` also accepts backend or intelligence. These containers run checks and exit. No production server or worker entrypoint is enabled.

Use Node 24 from .nvmrc, npm 11 and native PostgreSQL 17 tools on PATH. On Apple silicon with the standard Homebrew installation, run the following from the project root.

```sh
nvm use
export PATH="$(brew --prefix postgresql@17)/bin:$PATH"
npm ci --ignore-scripts
npm run verify
```

No running PostgreSQL service is needed. The package must have its catalog, time zone and library directories available. Run as an ordinary user in a clean shell without database environment variables. Each integration run initializes a fresh private directory, connects only over its local socket, and stops the test server before cleanup. Never supply live data. If shutdown fails, investigate the test directory before removing anything.

The [frozen specification map](docs/baseline-v2.md) describes a historical planning snapshot. Keep the original local history offline. No deployment job is configured.

## Verification boundaries

CI is configured for pull requests and main pushes with read-only permissions. It uses the same Node and npm versions as this local baseline and selects native PostgreSQL 17 tools. Use a clean install with dependency lifecycle scripts disabled. The optional macOS watcher is unnecessary for verification.

Use one installation for initdb, postgres, pg_ctl and createdb. For Homebrew check that the directories reported by pg_config --sharedir and pg_config --pkglibdir resolve after upgrades. Do not create a default cluster for tests. A failed shutdown reports the retained temporary path for investigation.

Run `npm run test:coverage --workspace frontend` for frontend unit coverage. The [frontend thresholds](frontend/vitest.config.ts) protect the production application separately and include the synthetic prototype in the combined result. The root coverage report measures backend and shared contracts. Chrome journeys run separately.

See the [verification requirements](docs/engineering-standard.md) and [executable coverage configuration](vitest.config.ts). The verification command builds the workspace, then launches synthetic browser regressions using the pinned Playwright Core dev dependency and an existing stable Google Chrome installation. Chrome and OpenSSL must be available on the runner. The tests use disposable browser contexts and isolated loopback HTTPS servers. No browser download runs during setup. Use `npm run test:browser` after a fresh build to repeat this step. Manual device rehearsal is separate. Schema coverage includes a seeded predecessor migration. Physical devices and independent acceptance remain separate checks.

## Synthetic overview study

The [prototype entry point](frontend/src/ui-prototypes/App.tsx) loads synthetic scenarios. Run `npm run docs` to check documentation links and baseline integrity with the [documentation verifier](scripts/verify-documentation.mjs).

With development dependencies installed, run `./node_modules/.bin/vite frontend --host 127.0.0.1 --port 5188` and visit [the local prototype](http://127.0.0.1:5188/prototype.html). The separate HTML entry is excluded from the normal production build. E reproduces the earlier overview, E1 emphasizes a short statement and E2 exposes the signed changes. Select Review, Ordinary or Repair in the study toolbar. Changes are local to the page and reset on reload. Upload stages a fixed synthetic example only. No real data, authentication, AI or durable financial operations.

### CI timing

Run `npm run verify` locally for the complete suite. In CI, `npm run verify:integration` checks repository rules, types, docs and cross-runtime compatibility alongside the three independent application checks. Four parallel browser jobs split the full journey list. To reproduce one after building the frontend, run `JOURNEY_SHARD=1/4 JOURNEY_CONCURRENCY=2 npm run test:browser` with the appropriate shard number. Leave both variables unset to run all journeys sequentially. CI runs two journeys at once per group. Each uses a separate HTTPS server, browser context and disposable database. Parallel jobs trade extra runner setup for a shorter wait. All jobs must pass.

## Starting another project

The [engineering starter](docs/engineering-starter/AGENTS.md) contains the portable workflow, [project record](docs/engineering-starter/PROJECT.md) and [learning procedure](docs/engineering-starter/LEARNING.md). Copy the three files together into a new project. Keep existing repository instructions and reconcile any differences before adoption.

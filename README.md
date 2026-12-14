# C’est Clair

Local M0 foundation. The React placeholder and injected Fastify health route prove the build boundary. There is no live ledger, login, application listener or deployment yet.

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

The coverage gate applies per backend and shared contract file. Minimums are 80% for statements, lines and functions and 60% for branches. The current two liveness files have no branches. The frontend only has a placeholder. Component and browser verification begin with design work. A18 fresh schema and upgrade evidence requires M2.

## Synthetic overview study

With development dependencies installed, run `./node_modules/.bin/vite frontend --host 127.0.0.1 --port 5188` and visit [the local prototype](http://127.0.0.1:5188/prototype.html). The separate HTML entry is excluded from the normal production build. E reproduces the earlier overview, E1 emphasizes a short statement and E2 exposes the signed changes. Select Review, Ordinary or Repair in the study toolbar. Changes are local to the page and reset on reload. Upload stages a fixed synthetic example only. No real data, authentication, AI or durable financial operations.

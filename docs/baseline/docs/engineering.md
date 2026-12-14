# P2 · Engineering policy

## Development loop

Read current status, selected roadmap item, linked rules and relevant decisions. Define observable acceptance examples and risks. For a behavior change capture a meaningful failing test before implementation. Fix the behavior with the smallest clear solution. Run focused checks, review the stable complete diff against correctness, security, privacy and readability, repair and rerun. Log evidence and known limitations before a focused local commit when authorized. After three fruitless repair rounds document the blocker and reassess the approach.

Use single-agent implementation, testing and self-review in separate passes. Never call self-review independent review. Independent delegation requires an explicit request. No historical approval transfers from BuildTrail.

## Code standards

Strict TypeScript with noUncheckedIndexedAccess and exactOptionalPropertyTypes. Prefer explicit conditions, descriptive domain names and ordinary functions. Introduce an adapter for a real external boundary. Avoid generic repository hierarchies and speculative extension points. Document non-obvious invariants. Parse all untrusted inputs and external outputs at runtime. No duplicated financial formulas in components. Keep calculation functions pure and return amounts alongside formula inputs and coverage indicators. Use structured errors and redact diagnostics by construction.

One root lockfile, pinned compatible versions and reproducible clean install. Server-only secrets never enter Vite configuration. Append migrations and verify checksums. Test native PostgreSQL in a new disposable cluster with a private Unix socket, no TCP listener and no ambient database configuration. Mark unavailable dependencies blocked. Mocks can verify error behavior but cannot prove integration.

## Git and verification

Use feature/, fix/ and chore/ branches and concise conventional commits with meaningful scopes. Keep one reviewable concern per PR. Explain user-visible behavior with an example, data and permission changes, concurrency, tests actually run, remaining risks and deployment implications. A local commit does not authorize a push, PR, merge or release.

Proposed verification chain — lockfile install, format check, lint, strict types, unit and contract tests, frontend component tests, database clean/upgrade and concurrency checks, API integration, browser journeys, documentation links and production build. Start with BuildTrail’s per-file backend thresholds of 80% statements, lines and functions and 60% branches. Require explicit examples for every financial invariant even when thresholds pass. Verify local OCR on compatible macOS separately. CI uses synthetic data and no paid model credentials. No continuous deployment during this phase.

## Documentation ownership

README is the index. WORK_LOG is chronological. STATUS records current scope. The decision register captures owner choices. At approved bootstrap freeze a reviewed baseline inside the repo with checksums. Later amendments reference decisions instead of rewriting history. Keep a repository BUILD_LOG for implementation evidence. Record releases separately by artifact and observed running version. Do not import chat archives, real ledger fixtures or screenshots into Git.

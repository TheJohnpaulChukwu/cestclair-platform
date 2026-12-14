# D22 · Native PostgreSQL on the private host

Approved by the owner, 13 December 2026, before M0. Supersedes only the SQLite selection in D16. Keep React, TypeScript, Node.js, one application and one owner. The owner approved the specifications and local M0. No live data, external processing, hosting or deployment authorized.

| Option | Fit for this ledger | Operational cost |
|---|---|---|
| SQLite | The simplest adequate personal option. One backend can queue short approvals while extraction runs separately. | Single writer and a future engine migration if the product moves to PostgreSQL. [SQLite guidance](https://sqlite.org/whentouse.html) |
| Native PostgreSQL | Selected for engineering familiarity, reusable concurrency practices and a possible later hosted version. Avoids a VM dependency for weekly use. | Maintain a local server, separate roles, upgrade planning, connection limits and service readiness. [Major upgrades](https://www.postgresql.org/docs/17/upgrading.html) |
| PostgreSQL under Podman or Docker Desktop | Useful for repeatable isolated stacks. Same database semantics. Podman was already installed with its machine stopped. | Requires a VM on this Mac, startup coordination and persistent volume management. [Podman](https://docs.podman.io/en/latest/markdown/podman-machine.1.html) and [Docker Desktop](https://docs.docker.com/desktop/features/vmm/) |

Neither capacity nor transaction volume forces this choice. The independent preference for SQLite on operational grounds was outweighed by the owner’s explicit choice of native PostgreSQL. No Supabase dependency, shared cluster provisioning or SaaS scope.

Use PostgreSQL 17 for initial local parity with BuildTrail. For future deployment use a dedicated database, separate migration and restricted application roles, local connections only, and a bounded pool. Ownership checks remain mandatory. [Row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) needs explicit policies and role tests before any multi-user claim. D18 remains unchanged.

M0 proves isolated, temporary native tests. M2 adds migration and concurrency evidence. M5 races overlapping batches. Before live use verify the database is ready before serving requests, fail closed on an unavailable or incompatible schema and never initialize a replacement for missing data. Verify restart and upgrade procedures separately from application releases.

# 09 · Deployment and operational plan

**Proposed only. No deployment has occurred.** Record the actual install, stop, update and removal commands after the runtime and paths are verified. Do not execute instructions from historical BuildTrail chats.

1. After local build approval, inspect available runtimes, Apple Vision availability, ports, disk space and existing private routes. Preserve Tailscale, Screens, FileVault, firewall and unrelated services. Use isolated synthetic data during development.
2. Build the selected commit with pinned dependencies. Identify its version, commit, schema version and artifact digest. Keep assets separate from persistent data and secrets. CI verifies code. Deployments require separate authorization.
3. Before migration identify the latest authorized export. The supplied December 10 snapshot is a comparison only. Parse embedded data without executing HTML. Preserve source ID, rows, account uncertainty, drafts, notes, budget and log. Reconcile each month, status, category and account in staging. A repeat import must add zero. Stop on unaccounted differences. Do not overwrite an occupied destination.
4. On deployment approval, install only the reviewed release. Bind loopback on a free port. Serve HTTPS privately through an unused Tailscale route. No public tunnel, port forwarding, unrelated route replacement or reboot. Application login remains mandatory. Confirm the intended owner/device scope.
5. A user LaunchAgent starts after user login. A working Tailscale daemon alone cannot establish app availability before login. Record that distinction. Check restart, release identity, access denial and a synthetic cross-device edit over cellular with Tailscale on. Verify denial with it off. Never reboot the host for this check.
6. On failure, stop only this app and preserve data. Withdraw only its route if needed. Return to the previous binary only if schema-compatible. Otherwise leave writes disabled for diagnosis. No database restore procedure is promised. A disk failure can destroy the only ledger.

Release record fields — approved scope, commit, schema, data comparison, route, last smoke check, outstanding risks and actual device evidence. Only synthetic results and redacted identifiers belong in Git. Real migration and deployment require separate go-aheads.

Under D22 verify PostgreSQL readiness, dedicated database identity, restricted application credentials, separate migration role and schema compatibility. Never expose a database port through the private HTTP route or initialize a replacement database on failure.

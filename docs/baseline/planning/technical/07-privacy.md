# 07 · Privacy and ownership

One owner and one private installation. Require authenticated app sessions even on Tailscale. Bind service to loopback. Use a reviewed password hashing implementation, server-side revocable sessions, opaque secure HttpOnly SameSite cookies, login throttling, session rotation, origin and CSRF checks for writes. Require reauthentication for sensitive configuration. Keep raw credentials out of source, logs and URLs.

| Exposure | Control | Evidence required |
|---|---|---|
| Financial routes opened signed out | Enforce session and ownership on each read, export and write | Unauthorized calls reveal no account details |
| Shared device | Clear private query state and object URLs on logout, lock on expiry | Back navigation and app restart reveal no old totals |
| PWA caching | Cache versioned static shell only. Private responses use no-store. Bypass service worker for data. | Offline shows unavailable state. No private cache entries |
| Untrusted image | Bound decoded size and processing time, isolate temporary files, clean on error and startup | Malformed, interrupted and oversized fixtures leave no permanent images |
| External inference | Local-only default and minimized opt-in per agreed scope | Denial, revoked consent and provider errors cause zero unauthorized sends |
| Logs and diagnostics | Allowlist request ID, route template, status, duration and error code | Synthetic merchant, amount, cookie and token markers absent |
| Physical disk access | Private data directory, restrictive permissions, no public assets or source-control copies | Review host data exposure before migration. No encryption-at-rest claim without evidence |

Record before/after financial values inside the authenticated audit store, separate from diagnostics. Store no raw screenshots there. Keep pending review records until resolved or explicitly discarded. Never embed private data in automated test fixtures. A compromised host or failed disk remains a residual risk. Backup and recovery are deferred by decision 18.

# Decision register · 2026-12-13 Calgary

The owner approved the directions below. The conversation supersedes conflicting historical handoff defaults. Specific tooling, thresholds and edge policies in the drafts remain reviewable proposals. New material decisions get a numbered record with context, alternatives, owner, decision, consequences, superseded IDs and verification.

| ID | Agreed direction | Consequence |
|---|---|---|
| D01 | Batch approval with exceptions | Review accuracy in four weeks or less. No automatic switch |
| D02 | Configurable budgets and categories | Manage multiple profiles. Reset seasonal spending |
| D03 | Mixed credit and chequing uploads | Aggregate first, mark attribution gaps |
| D04 | Independent income and expense profiles | Apply separate monthly snapshots |
| D05 | Fixed monthly projections | Detect recurring intervals without editing plans |
| D06 | AI assistance | Measure suggestions against known results |
| D07 | Hybrid local and cloud | External processing requires separate consent and cost review |
| D08 | Automatic insights first | Ask Clair deferred |
| D09 | Adaptive learning | Inspect, correct or disable learned rules |
| D10 | Configurable savings goals | Distinguish deposits from surplus |
| D11 | Suggested reallocations | Require approval and preserve original amounts |
| D12 | Optional close and reopen | January opens independently |
| D13 | Premium overview plus analytical detail | Approve design foundation before expanding |
| D14 | Installable responsive PWA | One codebase, online ledger |
| D15 | In-app notifications | No external pushes |
| D16 | React, TypeScript, Node.js, SQLite (database superseded by D22) | Single modular application |
| D17 | Private Tailscale plus application login | Verify both boundaries |
| D18 | No backup or recovery work for now | Supersedes original restore requirement. Track disk-loss risk |
| D19 | Personal product with future commercialization in mind | Keep portable interfaces. No commercial features now |
| D20 | BuildTrail engineering methodology | Single-agent, test-first, small verified commits after authorization |
| D21 | Autonomous planning and ongoing written log | P0–P2 only. Application implementation requires explicit approval |
| [D22](0022-native-postgresql.md) | Native PostgreSQL on macOS | Replaces SQLite in D16. Dedicated application database, disposable test clusters |

## Outstanding inputs by gate

- Before finalizing normal projections — regular giving amount. Until supplied, show unset. Other prior examples such as a $3,000 mortgage are illustrative only.
- Before card estimates — dated balance, actual limit, inclusion of pending amounts and enough attribution. No need to identify every historic account before using aggregate spending.
- Before cloud processing — provider, data fields, retention, allowed spend and scope. No permission inferred from hybrid design.
- Before migration — authoritative export including any later local browser edits, then explicit permission. Before deployment — exact destination, service lifecycle, access scope and separate approval.
- The owner approved the specifications and local M0. The child repository is local. No remote destination approved.

# Deferred work

| Item | Risk or trade-off | Revisit |
|---|---|---|
| TD01 Backup and recovery, explicitly deferred by the owner | Critical residual risk. Disk failure, deletion or corruption may permanently destroy the only ledger. CSV, revisions and undo cannot reconstruct everything. | Surface at go-live and next scope review. No automation or recovery work without a new decision |
| TD02 Pre-login availability | User LaunchAgent may be unavailable before login after power loss | Review actual service behavior before promising unattended access. Do not change Mac security settings |
| TD03 External model benchmark | Unknown privacy, cost and marginal accuracy | Compare local holdout results first. Obtain separate authorization before external use |
| TD04 Historical account gaps | Card projections unreliable with missing evidence | Reconcile an explicit balance anchor and affected transactions |
| TD05 Future product scope | Single-owner design does not establish multi-tenant isolation | Revisit identity, retention and operations before adding users |

Deferred features remain outside Release 1 unless a new owner decision changes the scope. No pending item authorizes a side project.

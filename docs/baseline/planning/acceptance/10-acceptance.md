# 10 · Release acceptance matrix

All scenarios are **planned and unrun**. Use isolated synthetic data until migration is authorized. For every result record commit, fixture version, environment, actual observation and evidence location. Distinguish simulated devices, real hardware, local tests, remote CI and deployment.

| ID | Exercise | Expected evidence |
|---|---|---|
| A01 | $100 card purchase, $15 refund, $50 repayment, $200 savings transfer | $85 spend, $35 debt from known zero, $200 contribution |
| A02 | Approve overlapping synthetic screenshots with $20 Dec 31 meal, $35 Jan 2 groceries, repeat and missing date | Real screenshot control and OCR give +$20 and +$35. Two unresolved items persist. Reimport adds $0 |
| A03 | Two legitimate identical $12 charges | Review allows keeping both. Spend $24 |
| A04 | Pending $80 Dec 31 posts Jan 2 at $82 | Explicit merge. December $82 once, January $0. $2 difference audited |
| A05 | Unclear direction, missing year, unreadable image, unsupported currency | No silent postings. Editable fallback or actionable failure |
| A06 | $3,000 expected, $1,000 received, $550 dining vs $500, unused $100 groceries | Projected $2,350, recorded $450. Approved $50 move yields projected $2,400 |
| A07 | Apply and retire profiles, January rollover, leap day and late edit | No historical mutation or duplicate months. Dec one-offs absent in Jan. Feb 29 only in leap year |
| A08 | Interrupt commit, lose response, double tap, replay with altered payload | No partial records, one receipt, changed payload rejected |
| A09 | Same row in two sessions, undo after later change, restart service | Stale edit rejected, later work protected, committed data survives |
| A10 | Both sides of card payment, unassigned expenses, uncertain anchor | Payment counted once, spending retained, no fabricated utilization |
| A11 | Mar 1, 15, 29 and Apr 12 at $42.25 each | March $126.75, timing variance $42.25, no budget mutation |
| A12 | $200 transfer allocated $120 and $80, add another cent | Reject excess. Withdrawals and goal archives retain history |
| A13 | Close December, import late row, move across closed months | Inbox persists, explicit reopen required, new review preserves prior version |
| A14 | Logout, browser back, blocked cloud, malicious screenshot, failed cleanup | No private cache disclosure or unauthorized send. Cleanup retried, diagnostics redacted |
| A15 | Correction, conflicting evidence, disable learned rule | Suggestions explain evidence. No retroactive edits |
| A16 | Keyboard, screen reader, zoom, phone, tablet, desktop and both themes | Approval and edits reachable, readable, no clipped controls. Record physical-device status separately |
| A17 | CSV with punctuation and formula-like merchant text | Correct selected month, safe cells, sums reconcile |
| A18 | Fresh schema and upgrade, attempted external PostgreSQL connection or path outside sandbox | Both valid schemas pass. Unsafe test target refused |
| A19 | Approved December migration and repeat | Match selected source by row, status, category and totals. No additional rows on repeat |
| A20 | Authorized PWA install and cellular device check | Same private ledger, denied off network and when signed out. Verify actual running release |
| A21 | Trial batch measurement | Time, denominator, unresolved count, errors and correction rate reported without promising automatic posting |

A01–A18 gate local scope as applicable. Unsupported capabilities stay explicitly unverified. A19–A20 require separate permission. A21 is post-launch. Restore testing is excluded by owner decision 18. No backup protection claim.

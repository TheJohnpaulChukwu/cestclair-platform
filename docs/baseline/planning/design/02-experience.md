# 02 · Design and interaction brief

Keep the December prototype’s recognizable expense categories and drill-downs. Use the lowercase wordmark **cestclair.** and product title **C’est Clair**. Give overview a calm financial summary, then progressively expose denser controls.

## Navigation and responsive behavior

- Phone — persistent Overview, Upload, Transactions, Budget and More. Keep month selection in the header. Stack totals. Show merchant, date, status and amount on a transaction row with a detail sheet for edits.
- iPad — collapsible navigation, large touch controls and a review list with a detail pane when space permits. In portrait retain batch totals and approval without covering the last candidate.
- Desktop — left navigation, sortable tables and a side inspector. Preserve filters, selection and scroll on return from a detail view.
- More — Savings, Card, Recurring, Analytics, Monthly Review, Notifications, Management, Settings. Tech spending has its own breakdown that separates one-off purchases from financing. Audit history is reachable from each record and batch.

## Screen acceptance

| Screen | First glance | Action and failure state |
|---|---|---|
| Overview | Income received, net spend, budget left, projected surplus, confirmed pending exposure, freshness | Tap any number for the calculation and filtered rows. A partial month is labelled. |
| Upload | Progress, ready and exception counts, totals per month | Action says “Approve 2 transactions”. Failed images can be retried individually. |
| Transactions | Search, date, account, category, type, status | Add, correct, move, reverse, undo or export selected month. Warn when a filter hides a new entry. |
| Budget | Original, adjusted, actual, pending portion and remaining | Offer a balanced move between categories with before/after preview. |
| Review | Reconciliation issues, comparisons and savings gap | Explain which months must reopen for late data. |
| Management | Current defaults and months using each profile | Preview impact. Preserve historical snapshots when deleting a template. |

Use semantic light/dark tokens for text, surfaces, focus, positive, warning and error. Default to system. Use tabular numerals, explicit CAD formatting, signed variances and labels alongside color. Show cumulative spending over time and category variances with equivalent tables. Respect reduced motion, keyboard navigation, screen reader names, focus restoration, text zoom and 44 px touch targets. Avoid page-wide horizontal scrolling.

Before extending the UI, review one synthetic month in both themes at 320, 390, 768, 1024 and 1440 px. Include loading, empty, offline, stale, over-budget and signed-out states. Record the approved reference and deviations. Simulated widths do not establish physical-device behavior.

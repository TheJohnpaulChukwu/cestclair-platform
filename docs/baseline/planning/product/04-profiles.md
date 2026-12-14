# 04 · Plans, savings and closing

## Monthly setup

Management supports create, rename, duplicate, edit, choose default, archive and delete for independent income and expense profiles. Categories have stable IDs, names, expense grouping and active status. Each expense line carries one fixed monthly projection. Income sources carry independent projected amounts. Frequency detection is advisory. Block duplicate lines and negative limits. Referenced categories can retire while historical names and values remain readable.

On first use or import, initialize the unique Calgary year-month from effective defaults for that period. Snapshot both profiles, display labels and savings target. Copy no actual transactions or unused allowances. Never borrow a future template for an earlier month. Offer explicit setup if none applies. Two simultaneous opens must produce one plan. Applying a replacement shows the delta and preserves all receipts and previous plan versions. Deleting a used profile retires the template. Ask for a replacement before retiring a default.

Seasonal giving and one-off tech allocations expire. Preserve separate tech financing. Normal giving remains unset pending input. Mark estimates provisional and keep income and savings targets editable.

## Calculations

For category c, actual A is purchases less refunds, and effective plan P is the snapshot plus approved adjustments. Include unbudgeted spend even when no line exists. Show a separate unbudgeted row.

- Remaining = sum(P) − sum(A). Negative is over budget.
- Recorded surplus = received income − sum(A). Goal transfers do not change it.
- Projected surplus = max(expected, received income) − sum(max(P, A)) across categories. This conservative planning estimate retains unused budget. Use recorded figures for completed periods.
- Savings gap = max(0, target − projected surplus). Show actual net contributions separately.

Example — expected $3,000, received $1,000, dining $550 against $500 and groceries $0 against $100 yields $2,350 projected and $450 recorded. Moving $50 groceries to dining leaves total budget unchanged and changes the forecast to $2,400. Preview this consequence. Both adjustments commit together only on explicit approval. Disallow a negative donor budget.

## Goals and reviews

Each goal has a name, target, dated starting balance, optional deadline, priority, intended monthly contribution and active/archived state. Support creation, editing, archiving and deletion with retained history. Progress = opening balance + net assigned contributions after the anchor. One transfer may split across goals up to its amount. Prevent double allocation. Show remaining amount floored at zero. For a future deadline, divide by remaining monthly contribution opportunities including the current month if still available, rounding required cents upward. Flag overdue goals separately. No projected finish without a positive contribution rate. Opening amounts are not monthly deposits.

Month-end review includes original and adjusted plan, recorded income and spending, goal transfers, card coverage, unresolved candidates and changes from prior month. Show incomplete comparisons explicitly. Closing is optional and records its own immutable review version and unresolved warnings. Later imports can wait in the inbox. Any financial edit touching a closed month requires explicit reopening with reason, including moves, merges and undo. Flag later dependent reviews as needing review. Reclosing yields a new version. Opening January never depends on closing December.

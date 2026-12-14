# 03 · Financial rules

Use integer CAD cents and calendar dates. Store amounts as positive magnitudes with an explicit kind. Reject zero amounts, excess decimal precision, invalid dates, unsafe integer ranges and non-CAD input. Aggregate with checked arithmetic. Show negative remaining balances honestly. A budget line can be zero.

| Confirmed event | Net expense | Received income | Card debt if attributable | Savings contributions |
|---|---:|---:|---:|---:|
| Purchase, posted or pending | +amount | 0 | +amount | 0 |
| Refund | −amount | 0 | −amount | 0 |
| Income received | 0 | +amount | 0 | 0 |
| Card repayment | 0 | 0 | −amount | 0 |
| Internal transfer | 0 | 0 | 0 | 0 |
| Goal contribution / withdrawal | 0 | 0 | 0 | +amount / −amount |

Only approved pending purchases enter immediately. Hold unsettled credits, payments and income outside received totals until confirmed settled. Display pending purchases as a subset of net spending. A real later refund is a distinct credit on its own date linked to the original where possible. A correction or reversal of an erroneous record removes its effect from the affected date and preserves history.

**Dates.** Use the purchase date when known. Store posting date separately. Block ambiguous dates, including yearless New Year entries, until resolved. A pending Dec 31 purchase posting Jan 2 remains December spending. A change from $80 to $82 needs confirmation and creates a $2 adjustment to the original month's spend. It never creates a second purchase.

**One event across accounts.** Match the chequing debit and card credit for the same repayment as two observations of one payment. Count it once. Hold suspected counterpart rows for confirmation. Unknown accounts are allowed for unambiguous spending. Never infer a card from an unknown source.

**Card basis.** Require limit > 0, a dated balance anchor and an explicit statement of which pending charges the anchor includes. Use the balance at the anchor plus subsequent attributable debt effects, excluding already included observations. An included $80 pending item settling for $82 adds only $2. If inclusion is uncertain, request reconciliation. Unknown attribution or missing periods mark coverage incomplete. Suppress precise utilization and paydown advice until reconciled. Changes before the anchor trigger a check of its basis rather than silently changing a confirmed statement.

For a complete basis, utilization = tracked debt / limit. Show a credit balance separately. For the user's strictly-below-30% target, largest qualifying debt in cents = ceil(limit × 30 / 100) − 1. Paydown estimate = max(0, debt − qualifying debt). At $1,000 limit and $300 owed the smallest payment is $0.01. Compare exact values before display rounding. This is a planning target, independent of statement amount due. Never initiate a payment.

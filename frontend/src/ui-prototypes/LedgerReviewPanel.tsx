import { Evidence } from "./Evidence.js";
import { useState } from "react";
import {
  formatScenarioCurrency,
  formatSignedCurrency,
  type FinancialSummary,
} from "./Analytics.js";
import { Icon } from "./Icons.js";
import {
  matchEvidence,
  candidates,
  buildComparisonSeries,
  type Comparison,
  priorGroceries,
  calculateSpendingTrend,
  sumRowAmountsCents,
  type ScenarioLedgerRow,
  type LedgerScenarioState,
  type applyScenarioAction,
} from "./ledger.js";
function Rows({
  rows,
  month = "Apr",
  staged = false,
}: {
  staged?: boolean;
  rows: ScenarioLedgerRow[];
  month?: string;
}) {
  const [filter, setFilter] = useState("");
  const found = rows.filter((r) =>
    (r.merchant + " " + r.category)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      {rows.length > 5 && (
        <input
          type="search"
          aria-label="Filter transactions"
          placeholder="Merchant or category"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      {found.length === 0 && <p>No matching transactions.</p>}
      {found.map((r, i) => (
        <details key={r.merchant + r.day + i}>
          <summary>
            {r.merchant} <b>{formatScenarioCurrency(r.amount)}</b>
            <small>
              {month} {r.day} · {r.account} · {r.category} ·{" "}
              {r.pending ? "Pending" : r.amount < 0 ? "Refund" : "Posted"}
            </small>
          </summary>
          <p>
            {staged
              ? "Awaiting approval. Excluded from spending."
              : r.merchant === "Summit Rentals"
                ? "$100 pending at the Apr 12 review. Posted Apr 14 at $110. Only the $10 increase counts toward this week’s change."
                : r.pending
                  ? "Already included in spending. The final amount may change."
                  : r.amount < 0
                    ? "Returned to the original category. Reduces spending."
                    : "Included once in " +
                      r.category.toLowerCase() +
                      " spending."}
          </p>
        </details>
      ))}
      {filter && (
        <p>
          Filtered total · {formatScenarioCurrency(sumRowAmountsCents(found))}
        </p>
      )}
    </>
  );
}
type LedgerReviewPanelProps = {
  initialCursor: number;
  comparison: Comparison;

  name: string;
  summary: FinancialSummary;
  scenarioState: LedgerScenarioState;
  open: (name: string) => void;
  act: (
    a: Parameters<typeof applyScenarioAction>[1],
    i?: number,
    reason?: string,
  ) => void;
};
export function LedgerReviewPanel({
  initialCursor,
  comparison,
  name,
  summary,
  scenarioState,
  open,
  act,
}: LedgerReviewPanelProps) {
  const item = summary.categories.find((c) => c.category === name);
  const count = summary.held.length;
  const [cursor, setCursor] = useState(initialCursor);
  const [reason, setReason] = useState("");
  const current = summary.held.find((v) => v.i >= cursor) ?? summary.held[0];
  const pending = summary.readyCount + summary.draftExcluded;
  const approval = pending > 0 && (
    <section className="approval">
      <h3>Approval preview</h3>
      {line("Added spending", summary.preview)}
      {line("Budget after approval", summary.left - summary.preview)}
      <p>
        {summary.readyCount} to include · {summary.draftExcluded} to exclude ·{" "}
        {count} held
      </p>
      <button className="primary" onClick={() => act("approve")}>
        Approve {pending} {pending === 1 ? "decision" : "decisions"}
      </button>
    </section>
  );

  const complete =
    scenarioState.completed &&
    !summary.delta &&
    scenarioState.batch !== "ready";
  const [query, setQuery] = useState(false);
  const review = (
    <button className="primary" onClick={() => open("Review")}>
      {count
        ? "Review (" + count + ")"
        : complete
          ? "Review complete"
          : pending
            ? "Check preview"
            : "Finish review"}
      <Icon name="next" />
    </button>
  );
  function line(label: string, n: number, to?: string) {
    const content = (
      <>
        <span>{label}</span>
        <b>{formatScenarioCurrency(n)}</b>
        {to && <Icon name="next" />}
      </>
    );
    return to ? (
      <button key={label} className="amount" onClick={() => open(to)}>
        {content}
      </button>
    ) : (
      <div key={label} className="amount">
        {content}
      </div>
    );
  }
  if (item)
    return (
      <>
        {line("Plan", item.plan)}
        {line("Spent", item.used)}
        {line("Remaining", item.plan - item.used)}
        {name === "Groceries" && (
          <>
            <p>
              {formatSignedCurrency(
                item.used - sumRowAmountsCents(priorGroceries),
              )}{" "}
              vs Mar 1–19. That includes refunds.{" "}
              {formatScenarioCurrency(item.reserve)} over the last 11 days of
              April averages{" "}
              {formatScenarioCurrency(Math.floor(item.reserve / 11))} a day.
              This is a budget reference, not a prediction.
            </p>
            <button onClick={() => setQuery(!query)}>
              {query ? "Hide" : "Compare"} March purchases <Icon name="down" />
            </button>
            {query && (
              <>
                <p>
                  March ·{" "}
                  {formatScenarioCurrency(sumRowAmountsCents(priorGroceries))}
                </p>
                <Rows month="Mar" rows={priorGroceries} />
              </>
            )}
          </>
        )}
        {name === "Other" && (
          <p>
            Internet · {formatScenarioCurrency(summary.committed)} due Apr 24.
            Included in this plan, still unpaid.
          </p>
        )}
        <h3>April transactions</h3>
        <Rows rows={item.items} />
      </>
    );
  switch (name) {
    case "Weekly brief":
      return (
        <>
          <p>
            Since Apr {scenarioState.completed ? 19 : 12} · remaining budget
          </p>
          {line("Opening amount", summary.left - summary.delta)}
          {line("Purchases", -summary.purchases, "Purchases")}
          {line("Refunds", summary.refunds, "Refunds")}
          {summary.adjustment > 0 &&
            line("Posted adjustment", -summary.adjustment, "Adjustment")}
          {line("Remaining now", summary.left, "Budget")}
          {count > 0 && <p>{count} excluded from totals</p>}
          {review}
        </>
      );
    case "Adjustment":
      return (
        <>
          <p>
            $100 pending → $110 posted. Spending rose $10, reducing budget left
            by $10.
          </p>
          <Rows
            rows={summary.rows.filter((r) => r.merchant === "Summit Rentals")}
          />
        </>
      );
    case "Purchases":
    case "Refunds":
      return (
        <Rows
          rows={summary.since.filter((r) =>
            name === "Purchases" ? r.amount > 0 : r.amount < 0,
          )}
        />
      );
    case "Income":
      return (
        <>
          {line("Apr 1 · Payroll", 240000)}
          {line("Apr 15 · Payroll", 240000)}
          {line("Income received", summary.income)}
          {line("Expected in April", summary.expected)}
        </>
      );
    case "Forecast surplus":
      return (
        <>
          {line(
            "Income used",
            Math.max(summary.income, summary.expected),
            "Income",
          )}
          {line("Spent", -summary.spent, "Spent")}
          {line("Recorded surplus", summary.income - summary.spent)}
          {line("Unused allowances", -summary.reserved, "Budget")}
          {line("Forecast surplus", summary.forecast)}
          <h3>What we’ve allowed for</h3>
          {line("Confirmed bill", summary.committed, "Other")}
          <p>Internet · Apr 24 · included in Other</p>
          {line("Flexible allowances", summary.flexible)}
          <p>
            These allowances haven’t been spent. The bill is counted once within
            the plan.
          </p>
          <details>
            <summary>Reserved by category</summary>
            {summary.categories
              .filter((c) => c.reserve)
              .map((c) => line(c.category, c.reserve, c.category))}
          </details>
          <details>
            <summary>Forecast assumptions</summary>
            <p>
              Use the higher of expected and received income. Subtract net
              spending and each category’s unused allowance. Overspending in one
              category doesn’t release another category’s plan. Pending
              purchases count once.
            </p>
          </details>
        </>
      );
    case "Budget":
      return (
        <>
          {line("April plan", summary.budget)}
          {line("Spent", -summary.spent, "Spent")}
          {line("Budget left", summary.left)}
          <h3>Remaining by category</h3>
          {summary.categories.map((c) =>
            line(c.category, c.plan - c.used, c.category),
          )}
        </>
      );
    case "Spent":
    case "Transactions":
      return (
        <>
          {line(
            "Purchases",
            sumRowAmountsCents(summary.rows.filter((r) => r.amount > 0)),
          )}
          {line(
            "Refunds",
            sumRowAmountsCents(summary.rows.filter((r) => r.amount < 0)),
          )}
          {line("Net spending", summary.spent)}
          <p>
            {formatScenarioCurrency(summary.pending)} pending included · {count}{" "}
            excluded
          </p>
          <Rows rows={summary.rows} />
        </>
      );
    case "Daily totals": {
      const prev = buildComparisonSeries(comparison, summary.budget);
      if (!prev) return <p>Comparison unavailable</p>;
      return (
        <>
          <p>
            Cumulative spending · CAD{" "}
            {comparison === "Budget"
              ? "· full month ceiling"
              : comparison === "Three months"
                ? "· mean through each day, Jan–Mar"
                : "· same days"}
          </p>
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>April</th>
                <th>
                  {comparison === "Three months" ? "Jan–Mar avg" : comparison}
                </th>
              </tr>
            </thead>
            <tbody>
              {calculateSpendingTrend(summary.rows).map((v, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>{formatScenarioCurrency(v)}</td>
                  <td>{formatScenarioCurrency(prev[i] ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button onClick={() => open("Spent")}>
            April rows <Icon name="next" />
          </button>
        </>
      );
    }
    case "Upload":
      return (
        <>
          <p>Sample batch only · no files leave this device.</p>
          {line(
            scenarioState.batch === "approved"
              ? "Approved"
              : "Ready for approval",
            sumRowAmountsCents(summary.batchRows),
          )}
          {scenarioState.scenario === "Batch" && (
            <p>
              40 rows · 35{" "}
              {scenarioState.batch === "approved" ? "approved" : "ready"} ·{" "}
              {scenarioState.batch === "idle" ? 5 : count} awaiting
              investigation
            </p>
          )}
          {scenarioState.batch === "approved" ? (
            <>
              <p>Approved once. See Transactions.</p>
              {review}
            </>
          ) : scenarioState.batch === "ready" ? (
            <>
              {approval}
              {count > 0 && review}
            </>
          ) : (
            <button className="primary" onClick={() => act("upload")}>
              {scenarioState.scenario === "Batch"
                ? "Stage 40 transactions"
                : "Stage sample batch"}
            </button>
          )}

          <details>
            <summary>Inspect {summary.batchRows.length} transactions</summary>
            <Rows
              rows={summary.batchRows}
              staged={scenarioState.batch !== "approved"}
            />
          </details>
        </>
      );
    case "Batch transactions":
      return (
        <>
          <p>
            Included from this import · {formatScenarioCurrency(summary.impact)}
          </p>
          <Rows rows={summary.posted} />
          <h3>Excluded</h3>
          {candidates.map((r, i) =>
            scenarioState.choices[i] === "exclude" &&
            scenarioState.committedRows.includes(i)
              ? line(r.merchant, r.amount)
              : null,
          )}
        </>
      );
    case "Review":
      return (
        <div aria-live="polite">
          {count > 0 && (
            <p>
              {count} excluded from totals ·{" "}
              {formatScenarioCurrency(summary.spent)} spent
            </p>
          )}
          {(current ? [current] : []).map(({ row, i }) => {
            const match = matchEvidence(i);
            return (
              <section className="exception" key={i}>
                <h3>{match ? "Possible duplicate" : "Missing date"}</h3>
                {match ? (
                  <>
                    <div className="pair">
                      {[match.existing, row].map((r, j) => (
                        <div key={j}>
                          <small>{j ? "Incoming" : "In ledger"}</small>
                          <strong>{r.merchant}</strong>
                          {r.account}
                          <br />
                          Apr {r.day} · {formatScenarioCurrency(r.amount)}
                          <small>{r.pending ? "Pending" : "Posted"}</small>
                        </div>
                      ))}
                    </div>
                    <p>
                      {match.differences.length
                        ? "Same date and amount. Different " +
                          match.differences.join(" and ").toLowerCase() +
                          "."
                        : "The visible details match. Check for a second purchase before excluding."}
                    </p>
                  </>
                ) : (
                  <>
                    {line(row.merchant, row.amount)}
                    <p>
                      {row.account} · Sample receipt shows Apr {row.day}.
                      Confirm the date to include.
                    </p>
                  </>
                )}
                <p>
                  Including adds {formatScenarioCurrency(row.amount)} to
                  spending. Excluding leaves totals unchanged.
                </p>
                <Evidence index={i} />
                <input
                  aria-label="Decision reason"
                  placeholder="Reason (optional)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="pair">
                  <button
                    onClick={() => {
                      act(
                        "accept",
                        i,
                        reason.trim() ||
                          (match
                            ? "Separate purchase confirmed"
                            : "Receipt date confirmed"),
                      );
                      setReason("");
                      setCursor(i + 1);
                    }}
                  >
                    {match ? "Keep both" : "Confirm Apr " + row.day}
                  </button>
                  <button
                    onClick={() => {
                      act("exclude", i, reason.trim() || "Manually skipped");
                      setReason("");
                      setCursor(i + 1);
                    }}
                  >
                    Exclude incoming
                  </button>
                </div>
                <button
                  onClick={() => {
                    setCursor(i + 1);
                    setReason("");
                    act("defer", i, reason.trim());
                  }}
                >
                  Decide later
                </button>
                {count === 1 && (
                  <small>Last open item. Close to resume later.</small>
                )}
              </section>
            );
          })}
          {scenarioState.choices.map((choice, i) =>
            choice === "held" ? null : (
              <div className="amount" key={i}>
                <span>
                  {candidates[i]?.merchant} ·{" "}
                  {!scenarioState.committedRows.includes(i) ? "draft · " : ""}
                  {choice === "accept" ? "include" : "exclude"}
                </span>
                {!scenarioState.committedRows.includes(i) && (
                  <button onClick={() => act("undo", i)}>Undo</button>
                )}
              </div>
            ),
          )}
          {scenarioState.scenario === "Batch" &&
          scenarioState.batch === "idle" ? (
            <button onClick={() => open("Upload")}>
              Stage 40 transactions
            </button>
          ) : null}
          {approval}
          {summary.received > 0 && (
            <section className="receipt">
              <h3>
                {pending || count ? "Import progress" : "Import reconciled"}
              </h3>
              {Object.entries({
                Received: summary.received,
                Included: summary.included,
                Excluded: summary.excluded,
                Outstanding:
                  summary.received - summary.included - summary.excluded,
              }).map(([k, v]) => (
                <div className="amount" key={k}>
                  {k}
                  <b>{v}</b>
                </div>
              ))}
              {line("New spending", summary.impact)}
              {line("Previous budget left", summary.opening)}
              {line("Updated budget left", summary.left)}
              <button onClick={() => open("Batch transactions")}>
                View transactions <Icon name="next" />
              </button>
            </section>
          )}
          {scenarioState.history.length > 0 && (
            <details>
              <summary>Decision history</summary>
              <ol>
                {scenarioState.history.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ol>
            </details>
          )}
          {!count &&
            !pending &&
            !(
              scenarioState.scenario === "Batch" &&
              scenarioState.batch === "idle"
            ) &&
            (complete ? (
              <>
                <h3>Weekly review complete</h3>
                <p>
                  Apr 19 · {formatScenarioCurrency(summary.left)} budget left.
                  Future changes start here.
                </p>
              </>
            ) : (
              <>
                <h3>Weekly checkpoint</h3>
                {line("Budget left", summary.left)}
                <p>
                  Complete this review to start measuring changes from Apr 19.
                  This won’t close the month.
                </p>
                <button className="primary" onClick={() => act("complete")}>
                  Complete weekly review
                </button>
              </>
            ))}
        </div>
      );

    default:
      return null;
  }
}

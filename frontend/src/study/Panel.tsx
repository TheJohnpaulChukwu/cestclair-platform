import { Evidence } from "./Evidence";
import { useState } from "react";
import { cash, signed, type Numbers } from "./Analytics";
import { Icon } from "./Icons";
import {
  matchEvidence,
  candidates,
  reference,
  type Comparison,
  priorGroceries,
  trend,
  sum,
  type Row,
  type Study,
  type change,
} from "./ledger.js";
function Rows({
  rows,
  month = "Apr",
  staged = false,
}: {
  staged?: boolean;
  rows: Row[];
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
            {r.merchant} <b>{cash(r.amount)}</b>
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
      {filter && <p>Filtered total · {cash(sum(found))}</p>}
    </>
  );
}
type Props = {
  initialCursor: number;
  comparison: Comparison;

  name: string;
  m: Numbers;
  s: Study;
  open: (name: string) => void;
  act: (a: Parameters<typeof change>[1], i?: number, reason?: string) => void;
};
export function Content({
  initialCursor,
  comparison,
  name,
  m,
  s,
  open,
  act,
}: Props) {
  const item = m.categories.find((c) => c.category === name);
  const count = m.held.length;
  const [cursor, move] = useState(initialCursor);
  const [reason, setReason] = useState("");
  const current = m.held.find((v) => v.i >= cursor) ?? m.held[0];
  const pending = m.readyCount + m.draftExcluded;
  const approval = pending > 0 && (
    <section className="approval">
      <h3>Approval preview</h3>
      {line("Added spending", m.preview)}
      {line("Budget after approval", m.left - m.preview)}
      <p>
        {m.readyCount} to include · {m.draftExcluded} to exclude · {count} held
      </p>
      <button className="primary" onClick={() => act("approve")}>
        Approve {pending} {pending === 1 ? "decision" : "decisions"}
      </button>
    </section>
  );

  const complete = s.completed && !m.delta && s.batch !== "ready";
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
        <b>{cash(n)}</b>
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
              {signed(item.used - sum(priorGroceries))} vs Mar 1–19. That
              includes refunds. {cash(item.reserve)} over the last 11 days of
              April averages {cash(Math.floor(item.reserve / 11))} a day. This
              is a budget reference, not a prediction.
            </p>
            <button onClick={() => setQuery(!query)}>
              {query ? "Hide" : "Compare"} March purchases <Icon name="down" />
            </button>
            {query && (
              <>
                <p>March · {cash(sum(priorGroceries))}</p>
                <Rows month="Mar" rows={priorGroceries} />
              </>
            )}
          </>
        )}
        {name === "Other" && (
          <p>
            Internet · {cash(m.committed)} due Apr 24. Included in this plan,
            still unpaid.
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
          <p>Since Apr {s.completed ? 19 : 12} · remaining budget</p>
          {line("Opening amount", m.left - m.delta)}
          {line("Purchases", -m.purchases, "Purchases")}
          {line("Refunds", m.refunds, "Refunds")}
          {m.adjustment > 0 &&
            line("Posted adjustment", -m.adjustment, "Adjustment")}
          {line("Remaining now", m.left, "Budget")}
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
          <Rows rows={m.rows.filter((r) => r.merchant === "Summit Rentals")} />
        </>
      );
    case "Purchases":
    case "Refunds":
      return (
        <Rows
          rows={m.since.filter((r) =>
            name === "Purchases" ? r.amount > 0 : r.amount < 0,
          )}
        />
      );
    case "Income":
      return (
        <>
          {line("Apr 1 · Payroll", 240000)}
          {line("Apr 15 · Payroll", 240000)}
          {line("Income received", m.income)}
          {line("Expected in April", m.expected)}
        </>
      );
    case "Forecast surplus":
      return (
        <>
          {line("Income used", Math.max(m.income, m.expected), "Income")}
          {line("Spent", -m.spent, "Spent")}
          {line("Recorded surplus", m.income - m.spent)}
          {line("Unused allowances", -m.reserved, "Budget")}
          {line("Forecast surplus", m.forecast)}
          <h3>What we’ve allowed for</h3>
          {line("Confirmed bill", m.committed, "Other")}
          <p>Internet · Apr 24 · included in Other</p>
          {line("Flexible allowances", m.flexible)}
          <p>
            These allowances haven’t been spent. The bill is counted once within
            the plan.
          </p>
          <details>
            <summary>Reserved by category</summary>
            {m.categories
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
          {line("April plan", m.budget)}
          {line("Spent", -m.spent, "Spent")}
          {line("Budget left", m.left)}
          <h3>Remaining by category</h3>
          {m.categories.map((c) =>
            line(c.category, c.plan - c.used, c.category),
          )}
        </>
      );
    case "Spent":
    case "Transactions":
      return (
        <>
          {line("Purchases", sum(m.rows.filter((r) => r.amount > 0)))}
          {line("Refunds", sum(m.rows.filter((r) => r.amount < 0)))}
          {line("Net spending", m.spent)}
          <p>
            {cash(m.pending)} pending included · {count} excluded
          </p>
          <Rows rows={m.rows} />
        </>
      );
    case "Daily totals": {
      const prev = reference(comparison, m.budget);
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
              {trend(m.rows).map((v, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>{cash(v)}</td>
                  <td>{cash(prev[i] ?? 0)}</td>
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
            s.batch === "approved" ? "Approved" : "Ready for approval",
            sum(m.batchRows),
          )}
          {s.scenario === "Batch" && (
            <p>
              40 rows · 35 {s.batch === "approved" ? "approved" : "ready"} ·{" "}
              {s.batch === "idle" ? 5 : count} awaiting investigation
            </p>
          )}
          {s.batch === "approved" ? (
            <>
              <p>Approved once. See Transactions.</p>
              {review}
            </>
          ) : s.batch === "ready" ? (
            <>
              {approval}
              {count > 0 && review}
            </>
          ) : (
            <button className="primary" onClick={() => act("upload")}>
              {s.scenario === "Batch"
                ? "Stage 40 transactions"
                : "Stage sample batch"}
            </button>
          )}

          <details>
            <summary>Inspect {m.batchRows.length} transactions</summary>
            <Rows rows={m.batchRows} staged={s.batch !== "approved"} />
          </details>
        </>
      );
    case "Batch transactions":
      return (
        <>
          <p>Included from this import · {cash(m.impact)}</p>
          <Rows rows={m.posted} />
          <h3>Excluded</h3>
          {candidates.map((r, i) =>
            s.choices[i] === "exclude" && s.committedRows.includes(i)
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
              {count} excluded from totals · {cash(m.spent)} spent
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
                          Apr {r.day} · {cash(r.amount)}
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
                  Including adds {cash(row.amount)} to spending. Excluding
                  leaves totals unchanged.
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
                      move(i + 1);
                    }}
                  >
                    {match ? "Keep both" : "Confirm Apr " + row.day}
                  </button>
                  <button
                    onClick={() => {
                      act("exclude", i, reason.trim() || "Manually skipped");
                      setReason("");
                      move(i + 1);
                    }}
                  >
                    Exclude incoming
                  </button>
                </div>
                <button
                  onClick={() => {
                    move(i + 1);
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
          {s.choices.map((choice, i) =>
            choice === "held" ? null : (
              <div className="amount" key={i}>
                <span>
                  {candidates[i]?.merchant} ·{" "}
                  {!s.committedRows.includes(i) ? "draft · " : ""}
                  {choice === "accept" ? "include" : "exclude"}
                </span>
                {!s.committedRows.includes(i) && (
                  <button onClick={() => act("undo", i)}>Undo</button>
                )}
              </div>
            ),
          )}
          {s.scenario === "Batch" && s.batch === "idle" ? (
            <button onClick={() => open("Upload")}>
              Stage 40 transactions
            </button>
          ) : null}
          {approval}
          {m.received > 0 && (
            <section className="receipt">
              <h3>
                {pending || count ? "Import progress" : "Import reconciled"}
              </h3>
              {Object.entries({
                Received: m.received,
                Included: m.included,
                Excluded: m.excluded,
                Outstanding: m.received - m.included - m.excluded,
              }).map(([k, v]) => (
                <div className="amount" key={k}>
                  {k}
                  <b>{v}</b>
                </div>
              ))}
              {line("New spending", m.impact)}
              {line("Previous budget left", m.opening)}
              {line("Updated budget left", m.left)}
              <button onClick={() => open("Batch transactions")}>
                View transactions <Icon name="next" />
              </button>
            </section>
          )}
          {s.history.length > 0 && (
            <details>
              <summary>Decision history</summary>
              <ol>
                {s.history.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ol>
            </details>
          )}
          {!count &&
            !pending &&
            !(s.scenario === "Batch" && s.batch === "idle") &&
            (complete ? (
              <>
                <h3>Weekly review complete</h3>
                <p>
                  Apr 19 · {cash(m.left)} budget left. Future changes start
                  here.
                </p>
              </>
            ) : (
              <>
                <h3>Weekly checkpoint</h3>
                {line("Budget left", m.left)}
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

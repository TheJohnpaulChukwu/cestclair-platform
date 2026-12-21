import {
  buildComparisonSeries,
  comparisons,
  type Comparison,
  calculateSpendingTrend,
  summarizeGroceries,
  type summarizeLedger,
} from "./ledger.js";
import { Icon } from "./Icons.js";
export type FinancialSummary = ReturnType<typeof summarizeLedger>;
export const formatScenarioCurrency = (cents: number) =>
  (cents < 0 ? "−" : "") +
  "$" +
  (Math.abs(cents) / 100).toLocaleString("en-CA");
export const formatSignedCurrency = (cents: number) =>
  (cents > 0 ? "+" : "") + formatScenarioCurrency(cents);
export function Analytics({
  summary,
  open,
  comparison,
  compare,
}: {
  summary: FinancialSummary;
  open: (s: string) => void;
  comparison: Comparison;
  compare: (value: Comparison) => void;
}) {
  const currentTrend = calculateSpendingTrend(summary.rows),
    comparisonTrend = buildComparisonSeries(comparison, summary.budget);
  if (!comparisonTrend) return null;
  const spendingDifferenceCents =
      summary.spent - Number(comparisonTrend.at(-1)),
    ceiling = comparison === "Budget",
    grocerySummary = summarizeGroceries(summary.rows);

  const scale =
    Math.ceil(Math.max(...currentTrend, ...comparisonTrend) / 100000) * 100000;
  const points = (values: number[]) =>
    values.reduce(
      (path, v, i) =>
        path + "H" + (i + 1) * 25 + "V" + (152 - (v * 150) / scale),
      values === comparisonTrend && ceiling
        ? "M0 " + (152 - (summary.budget * 150) / scale)
        : "M0 152",
    );
  return (
    <div className="analytics">
      <section>
        <div className="line">
          <h2>Spending</h2>
          <button onClick={() => open("Daily totals")}>
            {ceiling
              ? formatScenarioCurrency(Math.abs(spendingDifferenceCents)) +
                (spendingDifferenceCents > 0 ? " over" : " left")
              : formatSignedCurrency(spendingDifferenceCents) +
                (comparison === "March" ? " vs Mar" : " vs avg")}{" "}
            <Icon name="next" />
          </button>
        </div>
        <div className="legend">
          <span>Apr 1–19</span>
          <span>
            <select
              aria-label="Compare spending"
              value={comparison}
              onChange={(e) => compare(e.target.value as Comparison)}
            >
              {comparisons
                .filter((c) => buildComparisonSeries(c, summary.budget))
                .map((c) => (
                  <option key={c} value={c}>
                    {c === "Budget"
                      ? "Monthly limit"
                      : c === "March"
                        ? "Mar 1–19"
                        : "Jan–Mar avg"}
                  </option>
                ))}
            </select>
          </span>
        </div>
        <button
          className="plot"
          title="Open daily spending totals"
          onClick={() => open("Daily totals")}
        >
          <span className="sr">Cumulative spending by day</span>
          <span className="axis">
            <span>{formatScenarioCurrency(scale)}</span>
            <span>{formatScenarioCurrency(scale / 2)}</span>
            <span>$0</span>
          </span>
          <svg
            aria-hidden="true"
            viewBox="0 0 480 156"
            preserveAspectRatio="none"
          >
            {[2, 77, 152].map((y) => (
              <path key={y} stroke="var(--rule)" d={"M0 " + y + "H478"} />
            ))}
            <path
              d={points(comparisonTrend)}
              stroke="var(--muted)"
              strokeWidth="2"
              fill="none"
              strokeDasharray="5 4"
            />
            <path
              d={points(currentTrend)}
              stroke="currentColor"
              strokeWidth="3"
              fill="none"
            />
            <circle
              cx="475"
              cy={152 - (summary.spent * 150) / scale}
              r="4"
              fill="currentColor"
            />
          </svg>
          <span className="line">
            {[1, 5, 10, 15, 19].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </span>
        </button>
      </section>
      <section>
        <div className="line">
          <h2>By category</h2>
          <small>Spent / plan</small>
        </div>
        {summary.categories.map(({ category, used, plan }) => (
          <button
            className={"category " + (used > plan ? "warning" : "")}
            key={category}
            onClick={() => open(category)}
          >
            <Icon name={category} />
            <div>
              {category}
              {used > plan ? (
                <small>{formatScenarioCurrency(used - plan)} over</small>
              ) : category === "Groceries" ? (
                <small>
                  {formatSignedCurrency(
                    grocerySummary.current - grocerySummary.prior,
                  )}{" "}
                  vs Mar 1–19
                </small>
              ) : null}
            </div>
            <progress
              aria-hidden="true"
              value={Math.min(used, plan)}
              max={plan}
            />
            <span>
              {formatScenarioCurrency(used)} / {formatScenarioCurrency(plan)}
            </span>
          </button>
        ))}
      </section>
    </div>
  );
}

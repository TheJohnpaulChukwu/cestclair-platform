import {
  reference,
  comparisons,
  type Comparison,
  trend,
  grocery,
  type summarize,
} from "./ledger.js";
import { Icon } from "./Icons";
export type Numbers = ReturnType<typeof summarize>;
export const cash = (n: number) =>
  (n < 0 ? "−" : "") + "$" + (Math.abs(n) / 100).toLocaleString("en-CA");
export const signed = (n: number) => (n > 0 ? "+" : "") + cash(n);
export function Analytics({
  m,
  open,
  comparison,
  compare,
}: {
  m: Numbers;
  open: (s: string) => void;
  comparison: Comparison;
  compare: (value: Comparison) => void;
}) {
  const a = trend(m.rows),
    b = reference(comparison, m.budget);
  if (!b) return null;
  const diff = m.spent - Number(b.at(-1)),
    ceiling = comparison === "Budget",
    g = grocery(m.rows);

  const scale = Math.ceil(Math.max(...a, ...b) / 100000) * 100000;
  const points = (values: number[]) =>
    values.reduce(
      (path, v, i) =>
        path + "H" + (i + 1) * 25 + "V" + (152 - (v * 150) / scale),
      values === b && ceiling
        ? "M0 " + (152 - (m.budget * 150) / scale)
        : "M0 152",
    );
  return (
    <div className="analytics">
      <section>
        <div className="line">
          <h2>Spending</h2>
          <button onClick={() => open("Daily totals")}>
            {ceiling
              ? cash(Math.abs(diff)) + (diff > 0 ? " over" : " left")
              : signed(diff) +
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
                .filter((c) => reference(c, m.budget))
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
            <span>{cash(scale)}</span>
            <span>{cash(scale / 2)}</span>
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
              d={points(b)}
              stroke="var(--muted)"
              strokeWidth="2"
              fill="none"
              strokeDasharray="5 4"
            />
            <path
              d={points(a)}
              stroke="currentColor"
              strokeWidth="3"
              fill="none"
            />
            <circle
              cx="475"
              cy={152 - (m.spent * 150) / scale}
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
        {m.categories.map(({ category, used, plan }) => (
          <button
            className={"category " + (used > plan ? "warning" : "")}
            key={category}
            onClick={() => open(category)}
          >
            <Icon name={category} />
            <div>
              {category}
              {used > plan ? (
                <small>{cash(used - plan)} over</small>
              ) : category === "Groceries" ? (
                <small>{signed(g.current - g.prior)} vs Mar 1–19</small>
              ) : null}
            </div>
            <progress
              aria-hidden="true"
              value={Math.min(used, plan)}
              max={plan}
            />
            <span>
              {cash(used)} / {cash(plan)}
            </span>
          </button>
        ))}
      </section>
    </div>
  );
}

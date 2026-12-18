import { categoryGroupKey } from "../../shared/contracts/financial-planning";
import { useState } from "react";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
  type SavingsGoal,
} from "../../shared/contracts/financial-planning";
import type { LedgerSnapshot } from "../../shared/contracts/manual-transactions";
import { calculateSavingsGoalProgress } from "../../shared/contracts/goals";
import { money, amount } from "./amount";
import type { Props } from "./FinancialPlanningSettings";
import lake from "./study/lake.png";
type Data = Omit<Props, "rows"> & { rows: LedgerSnapshot["rows"] };
export function Overview({
  p,
  month,
  rows,
  inspect,
}: Data & { inspect: (id: string) => void }) {
  const plan = resolveMonthlyPlan(p, month),
    f = calculateFinancialForecast(plan, rows),
    rate = f.budget ? Math.round((100 * f.spent) / f.budget) : null;
  const spending = rows.filter(
    (r) => r.kind === "purchase" || r.kind === "refund",
  );
  function list(entries: Data["rows"]) {
    return entries.map((r) => (
      <div key={r.id}>
        <button className="detail" onClick={() => inspect(r.id)}>
          {r.date.slice(5)} · {r.merchant} ·{" "}
          {money(r.kind === "refund" ? -r.cents : r.cents)}{" "}
          {r.pending ? "pending" : ""}
        </button>
      </div>
    ));
  }
  const target = (p.goals ?? [])
    .filter((g) => !g.archived && g.start.slice(0, 7) <= month)
    .reduce((t, g) => t + g.monthly, 0);
  return (
    <section>
      <div className="vista">
        <div>
          <details>
            <summary>
              Budget left<strong>{money(f.left)}</strong>
            </summary>
            {money(f.budget)} planned less {money(f.spent)} spent. See
            categories below.
          </details>
          {rate !== null && (
            <>
              <progress
                value={Math.max(0, Math.min(100, rate))}
                max="100"
                aria-label="Budget consumed"
              />{" "}
              {rate}% spent
            </>
          )}
        </div>
        <img src={lake} alt="" />
      </div>
      <p>Synthetic · CAD · Manual coverage · Pending purchases included</p>
      <div className="metrics">
        <details>
          <summary>
            Income<strong>{money(f.income)}</strong>
          </summary>
          Received this month{list(rows.filter((r) => r.kind === "income"))}
        </details>
        <details>
          <summary>
            Spent<strong>{money(f.spent)}</strong>
          </summary>
          Purchases less refunds{list(spending)}
        </details>
        <details>
          <summary>
            Recorded surplus<strong>{money(f.recorded)}</strong>
          </summary>
          Income less spending. Transfers excluded.
        </details>
        <details>
          <summary>
            Forecast surplus<strong>{money(f.projected)}</strong>
          </summary>
          Higher of expected ({money(f.expected)}) and received income, less{" "}
          {money(f.reserved)}. Each category reserves the larger of allowance
          and actual spending. Unused allowances are estimates.
        </details>
      </div>
      {(!plan.budget.lines.length || !plan.income.lines.length) && (
        <p>
          Incomplete plan · provisional figures. Set allowances and expected
          income in Budget.
        </p>
      )}
      {target > 0 && (
        <details className="brief">
          <summary>
            Monthly savings target · {money(target)} · Forecast gap{" "}
            {money(Math.max(0, target - f.projected))}
          </summary>
          Target less forecast surplus, floored at zero. See Goals for actual
          deposits.
        </details>
      )}
      <h2>Spending by category</h2>
      {f.lines.length === 0 && (
        <p>Add a budget or record a purchase to get started.</p>
      )}
      {f.lines.map((l) => (
        <details className="category" key={l.key}>
          <summary>
            {l.name} · {money(l.spent)}{" "}
            {l.planned ? "of " + money(l.limit) : "unbudgeted"}{" "}
            {l.spent > l.limit
              ? " · " + money(l.spent - l.limit) + " over"
              : ""}
            {l.limit > 0 && (
              <progress
                aria-label={l.name}
                value={Math.min(l.limit, Math.max(0, l.spent))}
                max={l.limit}
              />
            )}
          </summary>
          {list(spending.filter((r) => categoryGroupKey(plan, r) === l.key))}
          Remaining · {money(l.limit - l.spent)}
        </details>
      ))}
    </section>
  );
}
export function Goals({ p, month, rows, submit }: Data) {
  const [draft, edit] = useState<SavingsGoal>(),
    [error, warn] = useState("");
  const goals = [...(p.goals ?? [])].sort((a, b) => a.priority - b.priority);
  if (draft)
    return (
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget),
            v = (k: string) => String(d.get(k));
          try {
            void submit({
              action: "goal",
              goal: {
                ...draft,
                name: v("name"),
                start: v("start"),
                deadline: v("deadline") || undefined,
                priority: Number(v("priority")),
                opening: amount(v("opening")),
                monthly: amount(v("monthly")),
                target: amount(v("target")),
              },
            });
          } catch {
            warn("Enter valid dollar amounts.");
          }
        }}
      >
        <h2>Goal details</h2>
        <label>
          Name
          <input name="name" defaultValue={draft.name} required />
        </label>
        <label>
          Opening balance as of
          <input name="start" type="date" defaultValue={draft.start} required />
        </label>
        {(["opening", "target", "monthly"] as const).map((k) => (
          <label key={k}>
            {k} CAD
            <input
              name={k}
              defaultValue={(draft[k] / 100).toFixed(2)}
              required
              inputMode="decimal"
            />
          </label>
        ))}
        <label>
          Deadline
          <input type="month" name="deadline" defaultValue={draft.deadline} />
        </label>
        <label>
          Priority
          <input
            type="number"
            min="1"
            required
            name="priority"
            defaultValue={draft.priority}
          />
        </label>
        <p role="alert">{error}</p>
        <button className="primary">Save goal</button>
        <button type="button" onClick={() => edit(undefined)}>
          Cancel
        </button>
      </form>
    );
  return (
    <>
      <button
        className="primary"
        onClick={() =>
          edit({
            id: crypto.randomUUID(),
            name: "",
            opening: 0,
            monthly: 0,
            start: month + "-01",
            priority: 1,
            target: 0,
            archived: false,
          })
        }
      >
        New goal
      </button>
      {goals.map((g) => {
        const a = calculateSavingsGoalProgress(p, g, month);
        return (
          <section key={g.id}>
            <h2>
              {g.name} {g.archived ? "· Archived" : ""}
            </h2>
            {g.start.slice(0, 7) > month ? (
              <p>Starts {g.start}</p>
            ) : (
              <>
                <strong>
                  {money(a.balance)} of {money(g.target)}
                </strong>{" "}
                · {money(a.remaining)} left
                <p>
                  Net assigned this month {money(a.net)} · Planned{" "}
                  {money(g.monthly)}{" "}
                  {a.late
                    ? "· Overdue"
                    : a.required !== null
                      ? "· " +
                        money(a.required) +
                        " required per month through " +
                        g.deadline
                      : ""}
                </p>
                <details>
                  <summary>Calculation</summary>Opening {money(g.opening)} on{" "}
                  {g.start}, plus assigned deposits less withdrawals after that
                  date. Required amounts include this month and round up to a
                  cent.
                  {Object.entries(p.assignments ?? {}).map(([id, v]) => {
                    const part = v.parts.find((a) => a.goal === g.id);
                    return part && v.date.slice(0, 7) <= month ? (
                      <p key={id}>
                        {v.date} · {money(part.cents * v.sign)}
                      </p>
                    ) : null;
                  })}
                </details>
              </>
            )}
            <button onClick={() => edit(g)}>Edit</button>{" "}
            <button
              onClick={() =>
                void submit({
                  action: "goal",
                  goal: { ...g, archived: !g.archived },
                })
              }
            >
              {g.archived ? "Restore" : "Archive"}
            </button>
          </section>
        );
      })}
      <h2>Assign transfers</h2>
      <p>
        Record contributions or withdrawals in Transactions. Split each amount
        once across goals. Restore archived goals before changing their
        allocations.
      </p>
      <p role="alert">{error}</p>
      {rows
        .filter((r) => ["withdrawal", "contribution"].includes(r.kind))
        .map((r) => (
          <details key={r.id}>
            <summary>
              {r.date} · {r.merchant} · {r.kind} {money(r.cents)}
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                try {
                  const previous = p.assignments?.[r.id]?.parts ?? [];
                  const parts: { goal: string; cents: number }[] = [],
                    release: string[] = [];
                  for (const goal of goals) {
                    const assigned = previous.some(
                      (part) => part.goal === goal.id,
                    );
                    if (assigned && goal.archived) {
                      warn(
                        "Restore the archived goal before changing the split.",
                      );
                      return;
                    }
                    if (goal.archived || goal.start >= r.date) continue;
                    const value = f.get(goal.id);
                    if (typeof value !== "string" || !value.trim()) {
                      warn(
                        "Enter zero to release an allocation. A missing amount cannot change the split.",
                      );
                      return;
                    }
                    const cents = amount(value);
                    if (cents) parts.push({ goal: goal.id, cents });
                    else if (assigned) release.push(goal.id);
                  }
                  if (parts.reduce((t, x) => t + x.cents, 0) > r.cents) {
                    warn("Split exceeds transfer.");
                    return;
                  }
                  void submit({
                    action: "assign",
                    event: r.id,
                    parts,
                    release,
                  });
                } catch {
                  warn("Check amounts.");
                }
              }}
            >
              {goals
                .filter((g) => g.start < r.date)
                .map((g) => {
                  const old = p.assignments?.[r.id]?.parts.find(
                    (a) => a.goal === g.id,
                  );
                  return !g.archived || old ? (
                    <label key={g.id}>
                      {g.name} CAD
                      <input
                        inputMode="decimal"
                        readOnly={g.archived}
                        name={g.id}
                        defaultValue={((old?.cents ?? 0) / 100).toFixed(2)}
                      />
                    </label>
                  ) : null;
                })}
              <button>Save split</button>
            </form>
          </details>
        ))}
    </>
  );
}

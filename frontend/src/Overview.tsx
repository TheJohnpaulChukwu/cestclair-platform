import { categoryGroupKey } from "../../shared/contracts/financial-planning.js";
import { useState } from "react";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
  type SavingsGoal,
} from "../../shared/contracts/financial-planning.js";
import type { LedgerSnapshot } from "../../shared/contracts/manual-transactions.js";
import { calculateSavingsGoalProgress } from "../../shared/contracts/goals.js";
import { formatCadFromCents, parseCadToCents } from "./currency.js";
import type { FinancialPlanningProps } from "./FinancialPlanningSettings.js";
import lake from "./ui-prototypes/lake.png";
type OverviewProps = Omit<FinancialPlanningProps, "rows"> & {
  rows: LedgerSnapshot["rows"];
};
export function Overview({
  financialPlans,
  month,
  rows,
  inspect,
}: OverviewProps & { inspect: (id: string) => void }) {
  const plan = resolveMonthlyPlan(financialPlans, month),
    forecast = calculateFinancialForecast(plan, rows),
    budgetSpentPercent = forecast.budget
      ? Math.round((100 * forecast.spent) / forecast.budget)
      : null;
  const spending = rows.filter(
    (transaction) =>
      transaction.kind === "purchase" || transaction.kind === "refund",
  );
  function renderTransactions(entries: OverviewProps["rows"]) {
    return entries.map((transaction) => (
      <div key={transaction.id}>
        <button className="detail" onClick={() => inspect(transaction.id)}>
          {transaction.date.slice(5)} · {transaction.merchant} ·{" "}
          {formatCadFromCents(
            transaction.kind === "refund"
              ? -transaction.cents
              : transaction.cents,
          )}{" "}
          {transaction.pending ? "pending" : ""}
        </button>
      </div>
    ));
  }
  const monthlySavingsTargetCents = (financialPlans.goals ?? [])
    .filter((goal) => !goal.archived && goal.start.slice(0, 7) <= month)
    .reduce((t, goal) => t + goal.monthly, 0);
  return (
    <section>
      <div className="vista">
        <div>
          <details>
            <summary>
              Budget left<strong>{formatCadFromCents(forecast.left)}</strong>
            </summary>
            {formatCadFromCents(forecast.budget)} planned less{" "}
            {formatCadFromCents(forecast.spent)} spent. See categories below.
          </details>
          {budgetSpentPercent !== null && (
            <>
              <progress
                value={Math.max(0, Math.min(100, budgetSpentPercent))}
                max="100"
                aria-label="Budget consumed"
              />{" "}
              {budgetSpentPercent}% spent
            </>
          )}
        </div>
        <img src={lake} alt="" />
      </div>
      <p>Synthetic · CAD · Manual coverage · Pending purchases included</p>
      <div className="metrics">
        <details>
          <summary>
            Income<strong>{formatCadFromCents(forecast.income)}</strong>
          </summary>
          Received this month
          {renderTransactions(
            rows.filter((transaction) => transaction.kind === "income"),
          )}
        </details>
        <details>
          <summary>
            Spent<strong>{formatCadFromCents(forecast.spent)}</strong>
          </summary>
          Purchases less refunds{renderTransactions(spending)}
        </details>
        <details>
          <summary>
            Recorded surplus
            <strong>{formatCadFromCents(forecast.recorded)}</strong>
          </summary>
          Income less spending. Transfers excluded.
        </details>
        <details>
          <summary>
            Forecast surplus
            <strong>{formatCadFromCents(forecast.projected)}</strong>
          </summary>
          Higher of expected ({formatCadFromCents(forecast.expected)}) and
          received income, less {formatCadFromCents(forecast.reserved)}. Each
          category reserves the larger of allowance and actual spending. Unused
          allowances are estimates.
        </details>
      </div>
      {(!plan.budget.lines.length || !plan.income.lines.length) && (
        <p>
          Incomplete plan · provisional figures. Set allowances and expected
          income in Budget.
        </p>
      )}
      {monthlySavingsTargetCents > 0 && (
        <details className="brief">
          <summary>
            Monthly savings target ·{" "}
            {formatCadFromCents(monthlySavingsTargetCents)} · Forecast gap{" "}
            {formatCadFromCents(
              Math.max(0, monthlySavingsTargetCents - forecast.projected),
            )}
          </summary>
          Target less forecast surplus, floored at zero. See Goals for actual
          deposits.
        </details>
      )}
      <h2>Spending by category</h2>
      {forecast.lines.length === 0 && (
        <p>Add a budget or record a purchase to get started.</p>
      )}
      {forecast.lines.map((budgetLine) => (
        <details className="category" key={budgetLine.key}>
          <summary>
            {budgetLine.name} · {formatCadFromCents(budgetLine.spent)}{" "}
            {budgetLine.planned
              ? "of " + formatCadFromCents(budgetLine.limit)
              : "unbudgeted"}{" "}
            {budgetLine.spent > budgetLine.limit
              ? " · " +
                formatCadFromCents(budgetLine.spent - budgetLine.limit) +
                " over"
              : ""}
            {budgetLine.limit > 0 && (
              <progress
                aria-label={budgetLine.name}
                value={Math.min(
                  budgetLine.limit,
                  Math.max(0, budgetLine.spent),
                )}
                max={budgetLine.limit}
              />
            )}
          </summary>
          {renderTransactions(
            spending.filter(
              (transaction) =>
                categoryGroupKey(plan, transaction) === budgetLine.key,
            ),
          )}
          Remaining · {formatCadFromCents(budgetLine.limit - budgetLine.spent)}
        </details>
      ))}
    </section>
  );
}
export function Goals({ financialPlans, month, rows, submit }: OverviewProps) {
  const [draft, setDraftGoal] = useState<SavingsGoal>(),
    [error, setValidationError] = useState("");
  const goals = [...(financialPlans.goals ?? [])].sort(
    (a, b) => a.priority - b.priority,
  );
  if (draft)
    return (
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget),
            readField = (fieldName: string) => String(formData.get(fieldName));
          try {
            void submit({
              action: "goal",
              goal: {
                ...draft,
                name: readField("name"),
                start: readField("start"),
                deadline: readField("deadline") || undefined,
                priority: Number(readField("priority")),
                opening: parseCadToCents(readField("opening")),
                monthly: parseCadToCents(readField("monthly")),
                target: parseCadToCents(readField("target")),
              },
            });
          } catch {
            setValidationError("Enter valid dollar amounts.");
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
        <button type="button" onClick={() => setDraftGoal(undefined)}>
          Cancel
        </button>
      </form>
    );
  return (
    <>
      <button
        className="primary"
        onClick={() =>
          setDraftGoal({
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
      {goals.map((goal) => {
        const goalProgress = calculateSavingsGoalProgress(
          financialPlans,
          goal,
          month,
        );
        return (
          <section key={goal.id}>
            <h2>
              {goal.name} {goal.archived ? "· Archived" : ""}
            </h2>
            {goal.start.slice(0, 7) > month ? (
              <p>Starts {goal.start}</p>
            ) : (
              <>
                <strong>
                  {formatCadFromCents(goalProgress.balance)} of{" "}
                  {formatCadFromCents(goal.target)}
                </strong>{" "}
                · {formatCadFromCents(goalProgress.remaining)} left
                <p>
                  Net assigned this month {formatCadFromCents(goalProgress.net)}{" "}
                  · Planned {formatCadFromCents(goal.monthly)}{" "}
                  {goalProgress.late
                    ? "· Overdue"
                    : goalProgress.required !== null
                      ? "· " +
                        formatCadFromCents(goalProgress.required) +
                        " required per month through " +
                        goal.deadline
                      : ""}
                </p>
                <details>
                  <summary>Calculation</summary>Opening{" "}
                  {formatCadFromCents(goal.opening)} on {goal.start}, plus
                  assigned deposits less withdrawals after that date. Required
                  amounts include this month and round up to a cent.
                  {Object.entries(financialPlans.assignments ?? {}).map(
                    ([id, v]) => {
                      const part = v.parts.find((a) => a.goal === goal.id);
                      return part && v.date.slice(0, 7) <= month ? (
                        <p key={id}>
                          {v.date} · {formatCadFromCents(part.cents * v.sign)}
                        </p>
                      ) : null;
                    },
                  )}
                </details>
              </>
            )}
            <button onClick={() => setDraftGoal(goal)}>Edit</button>{" "}
            <button
              onClick={() =>
                void submit({
                  action: "goal",
                  goal: { ...goal, archived: !goal.archived },
                })
              }
            >
              {goal.archived ? "Restore" : "Archive"}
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
        .filter((transaction) =>
          ["withdrawal", "contribution"].includes(transaction.kind),
        )
        .map((transaction) => (
          <details key={transaction.id}>
            <summary>
              {transaction.date} · {transaction.merchant} · {transaction.kind}{" "}
              {formatCadFromCents(transaction.cents)}
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const allocationFormData = new FormData(e.currentTarget);
                try {
                  const previous =
                    financialPlans.assignments?.[transaction.id]?.parts ?? [];
                  const parts: { goal: string; cents: number }[] = [],
                    release: string[] = [];
                  for (const goal of goals) {
                    const assigned = previous.some(
                      (part) => part.goal === goal.id,
                    );
                    if (assigned && goal.archived) {
                      setValidationError(
                        "Restore the archived goal before changing the split.",
                      );
                      return;
                    }
                    if (goal.archived || goal.start >= transaction.date)
                      continue;
                    const value = allocationFormData.get(goal.id);
                    if (typeof value !== "string" || !value.trim()) {
                      setValidationError(
                        "Enter zero to release an allocation. A missing amount cannot change the split.",
                      );
                      return;
                    }
                    const cents = parseCadToCents(value);
                    if (cents) parts.push({ goal: goal.id, cents });
                    else if (assigned) release.push(goal.id);
                  }
                  if (
                    parts.reduce((t, x) => t + x.cents, 0) > transaction.cents
                  ) {
                    setValidationError("Split exceeds transfer.");
                    return;
                  }
                  void submit({
                    action: "assign",
                    event: transaction.id,
                    parts,
                    release,
                  });
                } catch {
                  setValidationError("Check amounts.");
                }
              }}
            >
              {goals
                .filter((goal) => goal.start < transaction.date)
                .map((goal) => {
                  const old = financialPlans.assignments?.[
                    transaction.id
                  ]?.parts.find((a) => a.goal === goal.id);
                  return !goal.archived || old ? (
                    <label key={goal.id}>
                      {goal.name} CAD
                      <input
                        inputMode="decimal"
                        readOnly={goal.archived}
                        name={goal.id}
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

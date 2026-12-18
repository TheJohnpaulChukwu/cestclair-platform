import { useState } from "react";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
  type FinancialProfile,
  type MonthlyFinancialPlan,
  type FinancialPlans,
  type ForecastEntry,
} from "../../shared/contracts/financial-planning";
import { amount, money } from "./amount";
export type Props = {
  p: FinancialPlans;
  month: string;
  rows: ForecastEntry[];
  submit: (data: object) => Promise<void>;
};
export function FinancialPlanningSettings({
  p,
  month,
  rows,
  submit,
  basis,
}: Props & { basis: { l: number; r: number } }) {
  const plan = resolveMonthlyPlan(p, month),
    defaults = resolveMonthlyPlan({ ...p, months: {} }, month);
  const [draft, set] = useState<FinancialProfile>(),
    [once, mode] = useState(false),
    [preview, setPreview] = useState<MonthlyFinancialPlan>(),
    [seen, acknowledge] = useState(basis),
    [error, warn] = useState("");
  function show(pair?: MonthlyFinancialPlan) {
    setPreview(pair);
    acknowledge(basis);
  }
  const stale = seen.l !== basis.l || seen.r !== basis.r;
  function edit(t: FinancialProfile, monthly = false) {
    set(t);
    mode(monthly);
    show(undefined);
    warn("");
  }
  function impact(a: MonthlyFinancialPlan) {
    const f = calculateFinancialForecast(a, rows);
    return (
      money(f.budget) +
      " budget · " +
      money(f.expected) +
      " expected · " +
      money(f.projected) +
      " projected surplus"
    );
  }
  if (preview)
    return (
      <section>
        <h2>Review {month}</h2>
        <p>Before · {impact(plan)}</p>
        <p>After · {impact(preview)}</p>
        {[preview.budget, preview.income].map((t) => (
          <div key={t.kind}>
            <h3>{t.name}</h3>
            {t.lines.map((l) => (
              <p key={l.id}>
                {l.name} · {money(l.cents)}
              </p>
            ))}
          </div>
        ))}
        {stale ? (
          <>
            <p role="alert">
              The figures changed. Check the new comparison before approving.
            </p>
            <button onClick={() => acknowledge(basis)}>
              Review updated preview
            </button>
          </>
        ) : (
          <button
            className="primary"
            onClick={() =>
              void submit({ action: "apply", basis: seen, next: preview })
            }
          >
            Approve this month only
          </button>
        )}{" "}
        <button onClick={() => show(undefined)}>Cancel</button>
      </section>
    );
  if (draft)
    return (
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            const t = {
              ...draft,
              name: String(f.get("title")),
              lines: draft.lines.map((l) => ({
                ...l,
                name: String(f.get(l.id)),
                cents: amount(String(f.get(l.id + "value"))),
              })),
            };
            if (once) show({ ...plan, [t.kind]: t });
            else void submit({ action: "save", profile: t });
          } catch {
            warn("Use positive amounts or zero, with up to two decimals.");
          }
        }}
      >
        <h2>
          {once ? month : "Template"} · {draft.kind}
        </h2>
        <label>
          Name
          <input name="title" required defaultValue={draft.name} />
        </label>
        {draft.lines.map((l) => (
          <div className="line" key={l.id}>
            <label>
              {draft.kind === "budget" ? "Category" : "Source"}
              <input name={l.id} defaultValue={l.name} required />
            </label>
            <label>
              Monthly CAD
              <input
                inputMode="decimal"
                name={l.id + "value"}
                required
                defaultValue={(l.cents / 100).toFixed(2)}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                set({
                  ...draft,
                  lines: draft.lines.filter((a) => a.id !== l.id),
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            set({
              ...draft,
              lines: [
                ...draft.lines,
                { id: crypto.randomUUID(), name: "", cents: 0 },
              ],
            })
          }
        >
          Add line
        </button>
        <p role="alert">{error}</p>
        <div className="line">
          <button className="primary">
            {once ? "Preview adjustments" : "Save template"}
          </button>
          <button type="button" onClick={() => set(undefined)}>
            Cancel
          </button>
        </div>
      </form>
    );
  return (
    <>
      {[plan.budget, plan.income].map((t) => (
        <section key={t.kind}>
          <h2>
            {t.kind === "budget" ? "Allowances" : "Expected income"} · {t.name}
          </h2>
          {t.lines.map((l) => (
            <article key={l.id}>
              <strong>{l.name}</strong>
              {money(l.cents)}
            </article>
          ))}
          <button onClick={() => edit(t, true)}>
            Adjust {t.kind} this month
          </button>
        </section>
      ))}
      <h2>Settings · Profiles</h2>
      <p>
        Defaults from {month} apply to unopened months. Preview to replace this
        month’s amounts. Choose another default before retiring one.
      </p>
      {p.profiles.map((t) => (
        <article key={t.id}>
          <strong>
            {t.name} · {t.kind}
          </strong>
          {defaults[t.kind].id === t.id ? (
            "Default"
          ) : (
            <button
              onClick={() => void submit({ action: "default", id: t.id })}
            >
              Make default
            </button>
          )}
          <button onClick={() => edit(t)}>Edit</button>
          <button
            onClick={() =>
              edit({ ...t, id: crypto.randomUUID(), name: t.name + " copy" })
            }
          >
            Duplicate
          </button>
          <button onClick={() => show({ ...plan, [t.kind]: t })}>
            Preview
          </button>
          <button
            disabled={
              resolveMonthlyPlan({ ...p, months: {} }, "9999-12")[t.kind].id ===
              t.id
            }
            onClick={() => void submit({ action: "retire", id: t.id })}
          >
            Retire
          </button>
        </article>
      ))}
      <div className="line">
        {(["budget", "income"] as const).map((kind) => (
          <button
            key={kind}
            onClick={() =>
              edit({ kind, id: crypto.randomUUID(), name: "", lines: [] })
            }
          >
            New {kind} profile
          </button>
        ))}
      </div>
    </>
  );
}

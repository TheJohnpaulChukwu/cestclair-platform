import { useState } from "react";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
  type FinancialProfile,
  type MonthlyFinancialPlan,
  type FinancialPlans,
  type ForecastEntry,
} from "../../shared/contracts/financial-planning.js";
import { parseCadToCents, formatCadFromCents } from "./currency.js";
export type FinancialPlanningProps = {
  financialPlans: FinancialPlans;
  month: string;
  rows: ForecastEntry[];
  submit: (data: object) => Promise<void>;
};
export function FinancialPlanningSettings({
  financialPlans,
  month,
  rows,
  submit,
  basis,
}: FinancialPlanningProps & {
  basis: { ledgerRevision: number; workspaceRevision: number };
}) {
  const plan = resolveMonthlyPlan(financialPlans, month),
    defaults = resolveMonthlyPlan({ ...financialPlans, months: {} }, month);
  const [draftProfile, setDraftProfile] = useState<FinancialProfile>(),
    [isMonthlyOverride, setIsMonthlyOverride] = useState(false),
    [planPreview, setPlanPreview] = useState<MonthlyFinancialPlan>(),
    [reviewedRevisions, setReviewedRevisions] = useState(basis),
    [validationError, setValidationError] = useState("");
  function updatePlanPreview(pair?: MonthlyFinancialPlan) {
    setPlanPreview(pair);
    setReviewedRevisions(basis);
  }
  const isPreviewStale =
    reviewedRevisions.ledgerRevision !== basis.ledgerRevision ||
    reviewedRevisions.workspaceRevision !== basis.workspaceRevision;
  function editProfile(profile: FinancialProfile, monthly = false) {
    setDraftProfile(profile);
    setIsMonthlyOverride(monthly);
    updatePlanPreview(undefined);
    setValidationError("");
  }
  function formatPlanImpact(proposedPlan: MonthlyFinancialPlan) {
    const forecast = calculateFinancialForecast(proposedPlan, rows);
    return (
      formatCadFromCents(forecast.budget) +
      " budget · " +
      formatCadFromCents(forecast.expected) +
      " expected · " +
      formatCadFromCents(forecast.projected) +
      " projected surplus"
    );
  }
  if (planPreview)
    return (
      <section>
        <h2>Review {month}</h2>
        <p>Before · {formatPlanImpact(plan)}</p>
        <p>After · {formatPlanImpact(planPreview)}</p>
        {[planPreview.budget, planPreview.income].map((profile) => (
          <div key={profile.kind}>
            <h3>{profile.name}</h3>
            {profile.lines.map((line) => (
              <p key={line.id}>
                {line.name} · {formatCadFromCents(line.cents)}
              </p>
            ))}
          </div>
        ))}
        {isPreviewStale ? (
          <>
            <p role="alert">
              The figures changed. Check the new comparison before approving.
            </p>
            <button onClick={() => setReviewedRevisions(basis)}>
              Review updated preview
            </button>
          </>
        ) : (
          <button
            className="primary"
            onClick={() =>
              void submit({
                action: "apply",
                basis: {
                  l: reviewedRevisions.ledgerRevision,
                  r: reviewedRevisions.workspaceRevision,
                },
                next: planPreview,
              })
            }
          >
            Approve this month only
          </button>
        )}{" "}
        <button onClick={() => updatePlanPreview(undefined)}>Cancel</button>
      </section>
    );
  if (draftProfile)
    return (
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          try {
            const profile = {
              ...draftProfile,
              name: String(formData.get("title")),
              lines: draftProfile.lines.map((line) => ({
                ...line,
                name: String(formData.get(line.id)),
                cents: parseCadToCents(String(formData.get(line.id + "value"))),
              })),
            };
            if (isMonthlyOverride)
              updatePlanPreview({ ...plan, [profile.kind]: profile });
            else void submit({ action: "save", profile: profile });
          } catch {
            setValidationError(
              "Use positive amounts or zero, with up to two decimals.",
            );
          }
        }}
      >
        <h2>
          {isMonthlyOverride ? month : "Template"} · {draftProfile.kind}
        </h2>
        <label>
          Name
          <input name="title" required defaultValue={draftProfile.name} />
        </label>
        {draftProfile.lines.map((line) => (
          <div className="line" key={line.id}>
            <label>
              {draftProfile.kind === "budget" ? "Category" : "Source"}
              <input name={line.id} defaultValue={line.name} required />
            </label>
            <label>
              Monthly CAD
              <input
                inputMode="decimal"
                name={line.id + "value"}
                required
                defaultValue={(line.cents / 100).toFixed(2)}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                setDraftProfile({
                  ...draftProfile,
                  lines: draftProfile.lines.filter((a) => a.id !== line.id),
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
            setDraftProfile({
              ...draftProfile,
              lines: [
                ...draftProfile.lines,
                { id: crypto.randomUUID(), name: "", cents: 0 },
              ],
            })
          }
        >
          Add line
        </button>
        <p role="alert">{validationError}</p>
        <div className="line">
          <button className="primary">
            {isMonthlyOverride ? "Preview adjustments" : "Save template"}
          </button>
          <button type="button" onClick={() => setDraftProfile(undefined)}>
            Cancel
          </button>
        </div>
      </form>
    );
  return (
    <>
      {[plan.budget, plan.income].map((profile) => (
        <section key={profile.kind}>
          <h2>
            {profile.kind === "budget" ? "Allowances" : "Expected income"} ·{" "}
            {profile.name}
          </h2>
          {profile.lines.map((line) => (
            <article key={line.id}>
              <strong>{line.name}</strong>
              {formatCadFromCents(line.cents)}
            </article>
          ))}
          <button onClick={() => editProfile(profile, true)}>
            Adjust {profile.kind} this month
          </button>
        </section>
      ))}
      <h2>Settings · Profiles</h2>
      <p>
        Defaults from {month} apply to unopened months. Preview to replace this
        month’s amounts. Choose another default before retiring one.
      </p>
      {financialPlans.profiles.map((profile) => (
        <article key={profile.id}>
          <strong>
            {profile.name} · {profile.kind}
          </strong>
          {defaults[profile.kind].id === profile.id ? (
            "Default"
          ) : (
            <button
              onClick={() => void submit({ action: "default", id: profile.id })}
            >
              Make default
            </button>
          )}
          <button onClick={() => editProfile(profile)}>Edit</button>
          <button
            onClick={() =>
              editProfile({
                ...profile,
                id: crypto.randomUUID(),
                name: profile.name + " copy",
              })
            }
          >
            Duplicate
          </button>
          <button
            onClick={() =>
              updatePlanPreview({ ...plan, [profile.kind]: profile })
            }
          >
            Preview
          </button>
          <button
            disabled={
              resolveMonthlyPlan({ ...financialPlans, months: {} }, "9999-12")[
                profile.kind
              ].id === profile.id
            }
            onClick={() => void submit({ action: "retire", id: profile.id })}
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
              editProfile({
                kind,
                id: crypto.randomUUID(),
                name: "",
                lines: [],
              })
            }
          >
            New {kind} profile
          </button>
        ))}
      </div>
    </>
  );
}

// Disposable April study. All amounts in integer CAD cents.
export const plans = {
  Housing: 140000,
  Groceries: 70000,
  Transport: 50000,
  Dining: 40000,
  Other: 60000,
};
type Category = keyof typeof plans;
export type ScenarioLedgerRow = {
  day: number;
  merchant: string;
  category: Category;
  amount: number;
  pending: boolean;
  account: string;
};
function entry(
  day: number,
  merchant: string,
  category: Category,
  dollars: number,
  pending = false,
  account = "Credit card",
): ScenarioLedgerRow {
  return { account, day, merchant, category, amount: dollars * 100, pending };
}
const original = [
  entry(1, "Lakeview Homes", "Housing", 1400),
  entry(3, "Pine Market", "Groceries", 110),
  entry(4, "City Rail", "Transport", 70),
  entry(6, "Grove Foods", "Groceries", 160),
  entry(7, "Cedar Kitchen", "Dining", 90),
  entry(9, "Metro Pass", "Transport", 100),
  entry(11, "Pine Market", "Groceries", 80),
  entry(12, "Summit Rentals", "Transport", 110),
  entry(13, "City Rail", "Transport", 30),
  entry(13, "Juniper Café", "Dining", 10),
  entry(15, "Grove Foods", "Groceries", 95),
  entry(16, "Grove Foods", "Groceries", -40),
  entry(17, "Elk Bistro", "Dining", 25),
  entry(18, "Cedar Kitchen", "Dining", 85, true),
  entry(19, "Pine Market", "Groceries", 15),
  entry(19, "Juniper Café", "Dining", 20),
];
export const march = [
  1400, 85, 220, 65, 170, 0, 80, 50, 0, 15, 75, 0, 90, 30, 45, 65, 40, 0, 90,
].map((d, i) => entry(i + 1, "March daily total", "Other", d));
// March 3, 13 and 16 include a basket and other spending.
export const priorGroceries = [
  entry(3, "Pine Market", "Groceries", 200),
  entry(13, "Grove Foods", "Groceries", 75),
  entry(16, "Pine Market", "Groceries", 50),
];
export const candidates = [
  entry(15, "Pine Market", "Groceries", 95, false, "Chequing"),
  entry(16, "Maple Books", "Other", 28),
  entry(13, "City Rail", "Transport", 30),
  entry(17, "Cedar Supply", "Other", 67),
  entry(13, "Juniper Café", "Dining", 10),
];
export function matchEvidence(index: number) {
  const incoming = candidates[index];
  if (!incoming || index === 1 || index === 3) return;
  const existing = original.find(
    (r) => r.day === incoming.day && r.amount === incoming.amount,
  );
  if (!existing) return;
  const differences = [];
  if (existing.merchant !== incoming.merchant) differences.push("Merchant");
  if (existing.account !== incoming.account) differences.push("Account");
  if (existing.pending !== incoming.pending) differences.push("Status");
  return { incoming, existing, differences };
}
const sampleWeek = Array.from({ length: 7 }, (_, i) => [
  entry(13 + i, "Park & Ride", "Transport", 4 + i),
  entry(13 + i, "Mill Bakery", "Dining", 5 + i),
  entry(13 + i, "Lake Pharmacy", "Other", 8 + i, false, "Chequing"),
  entry(13 + i, "Hill Produce", "Groceries", 12 + i),
  entry(13 + i, "Station Coffee", "Dining", 3 + i),
]).flat();
export const batch = [
  entry(19, "Lake Café", "Dining", 20),
  entry(19, "Pine Market", "Groceries", 35),
];
export const scenarios = ["Review", "Ordinary", "Repair", "Batch"] as const;
export type Scenario = (typeof scenarios)[number];
export function createLedgerScenario(scenario: Scenario) {
  return {
    scenario,
    completed: false,
    reviewedBatch: false,
    committedRows: [] as number[],
    history: [] as string[],
    batch: "idle" as "idle" | "ready" | "approved",
    choices: (scenario === "Ordinary" || scenario === "Batch"
      ? []
      : candidates.slice(0, scenario === "Repair" ? 4 : 2)
    ).map((): "accept" | "exclude" | "held" => "held"),
  };
}
export type LedgerScenarioState = ReturnType<typeof createLedgerScenario>;
export function applyScenarioAction(
  state: LedgerScenarioState,
  action:
    "defer" | "undo" | "complete" | "approve" | "upload" | "exclude" | "accept",
  index = -1,
  reason = "",
): LedgerScenarioState {
  const describe = (verb: string) => [
    ...state.history,
    (candidates[index]?.merchant ?? "Batch") +
      " · " +
      verb +
      (reason ? " — " + reason : ""),
  ];
  switch (action) {
    case "defer":
      return state.choices[index] === "held"
        ? { ...state, history: describe("Deferred") }
        : state;
    case "undo":
      return state.completed ||
        state.committedRows.includes(index) ||
        !state.choices[index] ||
        state.choices[index] === "held"
        ? state
        : {
            ...state,
            history: describe("Draft undone"),
            choices: state.choices.map((v, i) => (i === index ? "held" : v)),
          };
    case "complete":
      if (state.scenario === "Batch" && state.batch === "idle") return state;
      return state.choices.length !== state.committedRows.length ||
        state.batch === "ready" ||
        (state.completed && (state.reviewedBatch || state.batch !== "approved"))
        ? state
        : {
            ...state,
            completed: true,
            reviewedBatch: state.batch === "approved",
          };
    case "upload":
      return state.batch === "idle"
        ? {
            ...state,
            batch: "ready",
            choices:
              state.scenario === "Batch"
                ? candidates.map(() => "held" as const)
                : state.choices,
          }
        : state;
    case "approve": {
      const committedRows = state.choices.flatMap((v, i) =>
        v === "held" ? [] : [i],
      );
      if (
        state.batch !== "ready" &&
        committedRows.length === state.committedRows.length
      )
        return state;
      const m = summarizeLedger(state);
      return {
        ...state,
        committedRows,
        batch: state.batch === "ready" ? "approved" : state.batch,
        history: describe(
          "Approved " +
            m.readyCount +
            " inclusions and " +
            m.draftExcluded +
            " exclusions",
        ),
      };
    }
    default:
      return state.choices[index] === "held"
        ? {
            ...state,
            history: describe(
              action === "accept" ? "Proposed inclusion" : "Proposed exclusion",
            ),
            choices: state.choices.map((v, i) => (i === index ? action : v)),
          }
        : state;
  }
}
export const sumRowAmountsCents = (rows: ScenarioLedgerRow[]) =>
  rows.reduce((n, r) => n + r.amount, 0);
export const calculateSpendingTrend = (rows: ScenarioLedgerRow[]) =>
  Array.from({ length: 19 }, (_, i) =>
    sumRowAmountsCents(rows.filter((r) => r.day <= i + 1)),
  );
export function summarizeGroceries(rows: ScenarioLedgerRow[]) {
  return {
    current: sumRowAmountsCents(rows.filter((r) => r.category === "Groceries")),
    prior: sumRowAmountsCents(priorGroceries),
  };
}
export function summarizeLedger(state: LedgerScenarioState) {
  const held = candidates.flatMap((row, i) =>
    state.choices[i] === "held" ? [{ row, i }] : [],
  );
  const accepted = candidates.filter(
    (_, i) => state.committedRows.includes(i) && state.choices[i] === "accept",
  );
  const drafts = candidates.flatMap((row, i) =>
    state.choices[i] &&
    state.choices[i] !== "held" &&
    !state.committedRows.includes(i)
      ? [{ row, i }]
      : [],
  );
  const base =
    state.scenario === "Repair"
      ? [...original, entry(18, "Spruce Auto", "Transport", 1360)]
      : original;
  const batchRows = state.scenario === "Batch" ? sampleWeek : batch;
  const added = state.batch === "approved" ? batchRows : [];
  const proposed = drafts
    .filter(({ i }) => state.choices[i] === "accept")
    .map(({ row }) => row);
  const ready = [...proposed, ...(state.batch === "ready" ? batchRows : [])];
  const posted = [...added, ...accepted];
  const received =
    state.choices.length + (state.batch === "idle" ? 0 : batchRows.length);
  const excluded = state.committedRows.length - accepted.length;
  const rows = [...base, ...accepted, ...added].sort((a, b) => b.day - a.day);
  const spent = sumRowAmountsCents(rows),
    pending = sumRowAmountsCents(rows.filter((r) => r.pending));
  const categories = (Object.keys(plans) as Category[]).map((category) => {
    const items = rows.filter((r) => r.category === category);
    const used = sumRowAmountsCents(items),
      plan = plans[category];
    return { category, items, used, plan, reserve: Math.max(0, plan - used) };
  });
  const reserved = categories.reduce((n, r) => n + r.reserve, 0);
  // A confirmed Apr 24 bill is already covered by Other in every fixture.
  const committed = 12000;
  const budget = Object.values(plans).reduce((a, b) => a + b, 0),
    left = budget - spent;
  const income = 240000 * 2,
    expected = 480000;
  const since = state.completed
    ? state.reviewedBatch
      ? []
      : added
    : rows.filter((r) => r.day > 12);
  const purchases = sumRowAmountsCents(since.filter((r) => r.amount > 0)),
    refunds = Math.abs(sumRowAmountsCents(since.filter((r) => r.amount < 0)));
  const adjustment = state.completed ? 0 : 1000;
  const delta = refunds - purchases - adjustment;
  return {
    posted,
    received,
    included: posted.length,
    excluded,
    impact: sumRowAmountsCents(posted),
    opening: budget - sumRowAmountsCents(base),
    drafts,
    preview: sumRowAmountsCents(ready),
    readyCount: ready.length,
    draftExcluded: drafts.length - proposed.length,
    batchRows,
    rows,
    held,
    spent,
    pending,
    categories,
    reserved,
    committed,
    flexible: reserved - committed,
    budget,
    left,
    income,
    expected,
    forecast: Math.max(income, expected) - spent - reserved,
    delta,
    purchases,
    refunds,
    adjustment,
    since,
  };
}
export const comparisons = ["March", "Budget", "Three months"] as const;
export type Comparison = (typeof comparisons)[number];
const history = [
  [1400, 0, 115, 40, 75, 50, 80, 0, 95, 0, 65, 0, 120, 40, 55, 0, 50, 70, 0],
  [1400, 50, 70, 0, 50, 90, 30, 50, 0, 65, 0, 30, 55, 20, 40, 50, 0, 30, 90],
].map((days) =>
  days.map((_, i) => days.slice(0, i + 1).reduce((a, b) => a + b, 0) * 100),
);
history.push(calculateSpendingTrend(march));
export function buildComparisonSeries(
  kind: Comparison,
  budget: number,
  months = history,
) {
  if (kind === "Budget")
    return budget > 0 ? Array<number>(19).fill(budget) : undefined;
  const selected = months.slice(kind === "March" ? -1 : -3);
  if (
    selected.length !== (kind === "March" ? 1 : 3) ||
    selected.some(
      (days) =>
        days.length !== 19 || !Array.from(days).every(Number.isSafeInteger),
    )
  )
    return;
  return selected[0]?.map((_, i) =>
    Math.round(
      selected.reduce((n, days) => n + Number(days[i]), 0) / selected.length,
    ),
  );
}

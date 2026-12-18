import { z } from "zod";
const planNameSchema = z.string().trim().min(1).max(80);
export const nonnegativeCentsSchema = z.int().nonnegative().max(100000000000);
const profileLineSchema = z.strictObject({
  id: z.uuid(),
  name: planNameSchema,
  cents: nonnegativeCentsSchema,
});
const financialProfileSchema = z.strictObject({
  id: z.uuid(),
  name: planNameSchema,
  kind: z.enum(["budget", "income"]),
  lines: z
    .array(profileLineSchema)
    .max(50)
    .refine(
      (lines) =>
        new Set(lines.map((line) => line.name.toLowerCase())).size ===
          lines.length &&
        new Set(lines.map((line) => line.id)).size === lines.length,
    ),
});
const monthlyPlanSchema = z
  .strictObject({
    budget: financialProfileSchema,
    income: financialProfileSchema,
  })
  .refine((p) => p.budget.kind === "budget" && p.income.kind === "income");
const planCommandFields = {
  key: z.uuid(),
  rev: z.int().nonnegative(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[012])$/),
};
const savingsGoalSchema = z
  .strictObject({
    id: z.uuid(),
    name: planNameSchema,
    start: z.iso.date(),
    opening: nonnegativeCentsSchema,
    target: nonnegativeCentsSchema.refine((n) => n > 0),
    monthly: nonnegativeCentsSchema,
    deadline: planCommandFields.month.optional(),
    priority: z.int().positive(),
    archived: z.boolean(),
  })
  .refine((g) => !g.deadline || g.deadline >= g.start.slice(0, 7));
export type SavingsGoal = z.infer<typeof savingsGoalSchema>;
const goalAllocationSchema = z.strictObject({
  goal: z.uuid(),
  cents: nonnegativeCentsSchema.refine((n) => n > 0),
});
const revisionBasisSchema = z
  .strictObject({ l: z.int().nonnegative(), r: z.int().nonnegative() })
  .optional();
export const financialPlanCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    ...planCommandFields,
    action: z.literal("goal"),
    goal: savingsGoalSchema,
  }),
  z.strictObject({
    ...planCommandFields,
    action: z.literal("assign"),
    basis: revisionBasisSchema,
    event: z.uuid(),
    release: z.array(z.uuid()).max(50).optional(),
    parts: z
      .array(goalAllocationSchema)
      .max(50)
      .refine(
        (allocations) =>
          new Set(allocations.map((allocation) => allocation.goal)).size ===
          allocations.length,
      ),
  }),
  z.strictObject({
    ...planCommandFields,
    action: z.literal("save"),
    profile: financialProfileSchema,
  }),
  z.strictObject({
    ...planCommandFields,
    action: z.literal("default"),
    id: z.uuid(),
  }),
  z.strictObject({
    ...planCommandFields,
    action: z.literal("retire"),
    id: z.uuid(),
  }),
  z.strictObject({ ...planCommandFields, action: z.literal("open") }),
  z.strictObject({
    ...planCommandFields,
    action: z.literal("apply"),
    basis: revisionBasisSchema,
    next: monthlyPlanSchema,
  }),
]);
export type FinancialProfile = z.infer<typeof financialProfileSchema>;
export type MonthlyFinancialPlan = z.infer<typeof monthlyPlanSchema>;
export type FinancialPlans = {
  rev: number;
  goals?: SavingsGoal[];
  assignments?: Record<
    string,
    {
      date: string;
      sign: number;
      parts: z.infer<typeof goalAllocationSchema>[];
    }
  >;
  profiles: FinancialProfile[];
  defaults: { month: string; value: FinancialProfile }[];
  months: Record<string, MonthlyFinancialPlan>;
};
export function resolveMonthlyPlan(
  financialPlans: FinancialPlans,
  month: string,
): MonthlyFinancialPlan {
  function selectDefaultProfile(
    kind: FinancialProfile["kind"],
  ): FinancialProfile {
    return (
      financialPlans.defaults
        .filter((d) => d.month <= month && d.value.kind === kind)
        .sort((a, b) => b.month.localeCompare(a.month))[0]?.value ?? {
        id:
          kind === "budget"
            ? "00000000-0000-4000-8000-000000000001"
            : "00000000-0000-4000-8000-000000000002",
        name: "No plan",
        kind,
        lines: [],
      }
    );
  }
  return (
    financialPlans.months[month] ?? {
      budget: selectDefaultProfile("budget"),
      income: selectDefaultProfile("income"),
    }
  );
}
export function findAllowanceId(plan: MonthlyFinancialPlan, name: string) {
  return (
    plan.budget.lines.find(
      (line) => line.name.toLowerCase() === name.trim().toLowerCase(),
    )?.id ?? null
  );
}
export type ForecastEntry = {
  kind: string;
  category: string;
  categoryId?: string | null;
  cents: number;
};
// Only fixture inputs predating attribution can omit categoryId. Explicit null
// means unassigned, including ambiguous upgrades. Never infer it from a new name.
export function categoryGroupKey(
  plan: MonthlyFinancialPlan,
  entry: ForecastEntry,
) {
  const id =
    entry.categoryId === undefined
      ? plan.budget.lines.find(
          (line) => line.name.toLowerCase() === entry.category.toLowerCase(),
        )?.id
      : entry.categoryId;
  return id ?? "unassigned:" + entry.category.toLowerCase();
}
export function calculateFinancialForecast(
  plan: MonthlyFinancialPlan,
  rows: ForecastEntry[],
) {
  const categories = new Map(
    plan.budget.lines.map((line) => [
      line.id,
      {
        key: line.id,
        name: line.name,
        limit: line.cents,
        spent: 0,
        planned: true,
      },
    ]),
  );
  let spent = 0,
    income = 0;
  for (const entry of rows) {
    if (entry.kind === "income") income += entry.cents;
    if (entry.kind !== "purchase" && entry.kind !== "refund") continue;
    const categoryKey = categoryGroupKey(plan, entry),
      categoryTotals = categories.get(categoryKey) ?? {
        key: categoryKey,
        name: entry.category,
        limit: 0,
        spent: 0,
        planned: false,
      };
    const netSpendCents = entry.kind === "refund" ? -entry.cents : entry.cents;
    spent += netSpendCents;
    categoryTotals.spent += netSpendCents;
    categories.set(categoryKey, categoryTotals);
  }
  const lines = [...categories.values()],
    expected = plan.income.lines.reduce(
      (sumCents, line) => sumCents + line.cents,
      0,
    ),
    budget = lines.reduce((sumCents, line) => sumCents + line.limit, 0),
    reserved = lines.reduce(
      (sumCents, line) => sumCents + Math.max(line.limit, line.spent),
      0,
    );
  const result = {
    expected,
    budget,
    spent,
    income,
    left: budget - spent,
    recorded: income - spent,
    reserved,
    projected: Math.max(expected, income) - reserved,
  };
  if (!Object.values(result).every(Number.isSafeInteger)) throw Error("range");
  return { ...result, lines };
}

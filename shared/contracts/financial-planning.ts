import { z } from "zod";
const name = z.string().trim().min(1).max(80);
export const cash = z.int().nonnegative().max(100000000000);
const line = z.strictObject({ id: z.uuid(), name, cents: cash });
const profile = z.strictObject({
  id: z.uuid(),
  name,
  kind: z.enum(["budget", "income"]),
  lines: z
    .array(line)
    .max(50)
    .refine(
      (ls) =>
        new Set(ls.map((l) => l.name.toLowerCase())).size === ls.length &&
        new Set(ls.map((l) => l.id)).size === ls.length,
    ),
});
const pair = z
  .strictObject({ budget: profile, income: profile })
  .refine((p) => p.budget.kind === "budget" && p.income.kind === "income");
const base = {
  key: z.uuid(),
  rev: z.int().nonnegative(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[012])$/),
};
const goal = z
  .strictObject({
    id: z.uuid(),
    name,
    start: z.iso.date(),
    opening: cash,
    target: cash.refine((n) => n > 0),
    monthly: cash,
    deadline: base.month.optional(),
    priority: z.int().positive(),
    archived: z.boolean(),
  })
  .refine((g) => !g.deadline || g.deadline >= g.start.slice(0, 7));
export type Goal = z.infer<typeof goal>;
const split = z.strictObject({
  goal: z.uuid(),
  cents: cash.refine((n) => n > 0),
});
const basis = z
  .strictObject({ l: z.int().nonnegative(), r: z.int().nonnegative() })
  .optional();
export const change = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("goal"), goal }),
  z.strictObject({
    ...base,
    action: z.literal("assign"),
    basis,
    event: z.uuid(),
    release: z.array(z.uuid()).max(50).optional(),
    parts: z
      .array(split)
      .max(50)
      .refine((ls) => new Set(ls.map((l) => l.goal)).size === ls.length),
  }),
  z.strictObject({ ...base, action: z.literal("save"), profile }),
  z.strictObject({ ...base, action: z.literal("default"), id: z.uuid() }),
  z.strictObject({ ...base, action: z.literal("retire"), id: z.uuid() }),
  z.strictObject({ ...base, action: z.literal("open") }),
  z.strictObject({ ...base, action: z.literal("apply"), basis, next: pair }),
]);
export type Template = z.infer<typeof profile>;
export type Pair = z.infer<typeof pair>;
export type FinancialPlans = {
  rev: number;
  goals?: Goal[];
  assignments?: Record<
    string,
    { date: string; sign: number; parts: z.infer<typeof split>[] }
  >;
  profiles: Template[];
  defaults: { month: string; value: Template }[];
  months: Record<string, Pair>;
};
export function current(p: FinancialPlans, month: string): Pair {
  function pick(kind: Template["kind"]): Template {
    return (
      p.defaults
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
  return p.months[month] ?? { budget: pick("budget"), income: pick("income") };
}
export function allowanceId(plan: Pair, name: string) {
  return (
    plan.budget.lines.find(
      (line) => line.name.toLowerCase() === name.trim().toLowerCase(),
    )?.id ?? null
  );
}
export type Entry = {
  kind: string;
  category: string;
  categoryId?: string | null;
  cents: number;
};
// Only fixture inputs predating attribution can omit categoryId. Explicit null
// means unassigned, including ambiguous upgrades. Never infer it from a new name.
export function groupKey(plan: Pair, r: Entry) {
  const id =
    r.categoryId === undefined
      ? plan.budget.lines.find(
          (l) => l.name.toLowerCase() === r.category.toLowerCase(),
        )?.id
      : r.categoryId;
  return id ?? "unassigned:" + r.category.toLowerCase();
}
export function forecast(plan: Pair, rows: Entry[]) {
  const categories = new Map(
    plan.budget.lines.map((l) => [
      l.id,
      { key: l.id, name: l.name, limit: l.cents, spent: 0, planned: true },
    ]),
  );
  let spent = 0,
    income = 0;
  for (const r of rows) {
    if (r.kind === "income") income += r.cents;
    if (r.kind !== "purchase" && r.kind !== "refund") continue;
    const k = groupKey(plan, r),
      a = categories.get(k) ?? {
        key: k,
        name: r.category,
        limit: 0,
        spent: 0,
        planned: false,
      };
    const net = r.kind === "refund" ? -r.cents : r.cents;
    spent += net;
    a.spent += net;
    categories.set(k, a);
  }
  const lines = [...categories.values()],
    expected = plan.income.lines.reduce((t, l) => t + l.cents, 0),
    budget = lines.reduce((t, l) => t + l.limit, 0),
    reserved = lines.reduce((t, l) => t + Math.max(l.limit, l.spent), 0);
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

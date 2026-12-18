import { randomUUID as id } from "node:crypto";
import type { LedgerService } from "../../src/ledger/ledger.service.js";
export async function seedFinancialWorkspace(ledger: LedgerService) {
  const month = "2026-12";
  let rev = 0;
  const plan = (data: object) =>
    ledger.applyFinancialPlanChange({ month, key: id(), rev: rev++, ...data });
  for (const kind of ["budget", "income"]) {
    const figures: Record<string, number> =
      kind === "budget"
        ? {
            Home: 1600,
            Groceries: 700,
            Dining: 350,
            Transit: 250,
            Utilities: 200,
            Personal: 500,
          }
        : { Salary: 4800 };
    await plan({
      action: "save",
      profile: {
        kind,
        id: id(),
        name: kind === "budget" ? "Everyday" : "Payroll",
        lines: Object.entries(figures).map(([name, v]) => ({
          name,
          id: id(),
          cents: v * 100,
        })),
      },
    });
  }
  await plan({ action: "open" });
  const goal = id();
  await plan({
    action: "goal",
    goal: {
      id: goal,
      name: "House fund",
      opening: 720000,
      start: "2026-11-30",
      target: 2400000,
      priority: 1,
      deadline: "2028-06",
      monthly: 100000,
      archived: false,
    },
  });
  const lines = (await ledger.getLedgerSnapshot()).plans!.months[month]!.budget
    .lines;
  for (const [day, merchant, kind, category, dollars] of [
    ["01", "Cedar Studio", "income", "Salary", 2400],
    ["01", "Lakeview Suites", "purchase", "Home", 1600],
    ["02", "Grove Foods", "purchase", "Groceries", 420],
    ["04", "Juniper Table", "purchase", "Dining", 150],
    ["06", "City Transit", "purchase", "Transit", 120],
    ["08", "Grove Foods", "refund", "Groceries", 40],
    ["10", "Card payment", "repayment", "Cards", 200],
    ["12", "Cash reserve", "transfer", "Transfers", 100],
    ["15", "Cedar Studio", "income", "Salary", 2400],
    ["16", "House fund", "contribution", "Savings", 750],
    ["17", "Northern Light", "purchase", "Utilities", 110],
  ] as const) {
    const t = await ledger.submitTransactionCommand({
      key: id(),
      date: month + "-" + day,
      merchant,
      kind,
      ...(kind === "repayment" ? { payment: "independent" } : {}),
      category,
      planRev: rev,
      planMonth: month,
      categoryId: lines.find((line) => line.name === category)?.id ?? null,
      cents: dollars * 100,
      currency: "CAD",
      action: "add",
      account: ["Groceries", "Dining"].includes(category) ? "card" : "chequing",
      pending: day === "17",
    });
    if (kind === "contribution")
      await plan({
        action: "assign",
        basis: { l: t.l, r: t.r },
        event: t.id,
        parts: [{ goal, cents: t.cents }],
      });
  }
}

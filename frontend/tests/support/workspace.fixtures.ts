import type { LedgerSnapshot } from "../../../shared/contracts/manual-transactions.js";
import type {
  FinancialPlans,
  MonthlyFinancialPlan,
} from "../../../shared/contracts/financial-planning.js";

export const month = "2026-12";
export const diningId = "a3b38940-825c-4dab-9b85-0dbda6af0867";
export function financialPlans(): FinancialPlans {
  const plan: MonthlyFinancialPlan = {
    budget: {
      id: "a3b38940-825c-4dab-9b85-0dbda6af0868",
      kind: "budget",
      name: "Essentials",
      lines: [{ id: diningId, name: "Dining", cents: 10000 }],
    },
    income: {
      id: "a3b38940-825c-4dab-9b85-0dbda6af0869",
      kind: "income",
      name: "Pay",
      lines: [
        {
          id: "a3b38940-825c-4dab-9b85-0dbda6af0870",
          name: "Salary",
          cents: 200000,
        },
      ],
    },
  };
  const profiles = [plan.budget, plan.income];
  return {
    rev: 3,
    profiles,
    defaults: profiles.map((value) => ({ month, value })),
    months: { [month]: plan },
  };
}

type Transaction = LedgerSnapshot["rows"][number];
export function purchase(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "a3b38940-825c-4dab-9b85-0dbda6af0871",
    date: "2026-12-15",
    merchant: "Test cafe",
    account: "card",
    kind: "purchase",
    category: "Dining",
    categoryId: diningId,
    posted: null,
    pending: false,
    related: null,
    history: [],
    cents: 1250,
    rev: 2,
    ...overrides,
  };
}
export function snapshot(rows: Transaction[] = []): LedgerSnapshot {
  return {
    l: 4,
    r: 7,
    plans: financialPlans(),
    rows,
    total: 0,
    income: 0,
    savings: 0,
    debtChange: 0,
  };
}

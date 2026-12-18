export const kinds = [
  "purchase",
  "refund",
  "income",
  "repayment",
  "transfer",
  "contribution",
  "withdrawal",
] as const;
import { z } from "zod";

const positive = z.int().positive();
const text = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\p{Cc}]+$/u);
const base = { key: z.uuid() };
const existing = { ...base, id: z.uuid(), rev: positive, reason: text };
// Optional on the wire for historical replay and installations without a plan.
const attribution = {
  planRev: z.int().nonnegative().optional(),
  planMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[012])$/)
    .optional(),
  categoryId: z.uuid().nullable().optional(),
};
export const command = z.discriminatedUnion("action", [
  z.strictObject({
    ...base,
    action: z.literal("add"),
    date: z.iso.date().refine((s) => !s.startsWith("0000")),
    currency: z.literal("CAD"),
    merchant: text,
    kind: z.enum(kinds).optional(),
    account: z.enum(["unknown", "chequing", "card", "savings"]).optional(),
    pending: z.boolean().optional(),
    related: z.uuid().optional(),
    // Older receipts must still parse. New writes require an explicit decision after replay lookup.
    payment: z.enum(["independent", "counterpart"]).optional(),
    relatedRev: positive.optional(),
    ...attribution,
    category: text,
    cents: positive,
  }),
  z.strictObject({
    ...existing,
    action: z.literal("edit"),
    reason: text.optional(),
    ...attribution,
    category: text.optional(),
    cents: positive.optional(),
    posted: z.iso.date().optional(),
  }),
  z.strictObject({
    ...existing,
    action: z.literal("undo"),
    operation: z.uuid(),
  }),
]);
export type Command = z.infer<typeof command>;
export type Receipt = {
  key: string;
  id: string;
  rev: number;
  l: number;
  r: number;
  cents: number;
};
export type View = {
  plans?: import("./financial-planning.js").FinancialPlans;
  l: number;
  r: number;
  total: number;
  income: number;
  debtChange: number;
  savings: number;
  rows: {
    id: string;
    date: string;
    merchant: string;
    kind: (typeof kinds)[number];
    account: string;
    posted: string | null;
    pending: boolean;
    related: string | null;
    category: string;
    categoryId: string | null;
    history: {
      operation: string;
      action: string;
      reason: string | null;
      category: string | null;
      cents: number;
      rev: number;
    }[];
    cents: number;
    rev: number;
  }[];
};

// Only full snapshots replace the visible totals. Receipts are historical.
export function display(current: View, incoming: View) {
  return incoming.l < current.l || incoming.r < current.r ? current : incoming;
}

export function totals(
  rows: (Pick<View["rows"][number], "cents" | "kind" | "account"> & {
    related?: string | null;
  })[],
) {
  let total = 0,
    income = 0,
    debtChange = 0,
    savings = 0;
  for (const { kind, cents, account, related } of rows) {
    const expense =
      kind === "purchase" ? cents : kind === "refund" ? -cents : 0;
    total += expense;
    if (kind === "income") income += cents;
    if (kind === "contribution") savings += cents;
    if (kind === "withdrawal") savings -= cents;
    if (kind === "repayment" && !related) debtChange -= cents;
    else if (account === "card") debtChange += expense;
  }
  return { total, income, debtChange, savings };
}

export const transactionKinds = [
  "purchase",
  "refund",
  "income",
  "repayment",
  "transfer",
  "contribution",
  "withdrawal",
] as const;
import { z } from "zod";

const positiveIntegerSchema = z.int().positive();
const transactionTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\p{Cc}]+$/u);
const operationFields = { key: z.uuid() };
const existingTransactionFields = {
  ...operationFields,
  id: z.uuid(),
  rev: positiveIntegerSchema,
  reason: transactionTextSchema,
};
// Optional on the wire for historical replay and installations without a plan.
const planAttributionFields = {
  planRev: z.int().nonnegative().optional(),
  planMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[012])$/)
    .optional(),
  categoryId: z.uuid().nullable().optional(),
};
export const manualTransactionCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    ...operationFields,
    action: z.literal("add"),
    date: z.iso.date().refine((s) => !s.startsWith("0000")),
    currency: z.literal("CAD"),
    merchant: transactionTextSchema,
    kind: z.enum(transactionKinds).optional(),
    account: z.enum(["unknown", "chequing", "card", "savings"]).optional(),
    pending: z.boolean().optional(),
    related: z.uuid().optional(),
    // Older receipts must still parse. New writes require an explicit decision after replay lookup.
    payment: z.enum(["independent", "counterpart"]).optional(),
    relatedRev: positiveIntegerSchema.optional(),
    ...planAttributionFields,
    category: transactionTextSchema,
    cents: positiveIntegerSchema,
  }),
  z.strictObject({
    ...existingTransactionFields,
    action: z.literal("edit"),
    reason: transactionTextSchema.optional(),
    ...planAttributionFields,
    category: transactionTextSchema.optional(),
    cents: positiveIntegerSchema.optional(),
    posted: z.iso.date().optional(),
  }),
  z.strictObject({
    ...existingTransactionFields,
    action: z.literal("undo"),
    operation: z.uuid(),
  }),
]);
export type ManualTransactionCommand = z.infer<
  typeof manualTransactionCommandSchema
>;
export type TransactionReceipt = {
  key: string;
  id: string;
  rev: number;
  l: number;
  r: number;
  cents: number;
};
export type LedgerSnapshot = {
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
    kind: (typeof transactionKinds)[number];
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
export function selectLatestSnapshot(
  current: LedgerSnapshot,
  incoming: LedgerSnapshot,
) {
  return incoming.l < current.l || incoming.r < current.r ? current : incoming;
}

export function calculateLedgerTotals(
  rows: (Pick<LedgerSnapshot["rows"][number], "cents" | "kind" | "account"> & {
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

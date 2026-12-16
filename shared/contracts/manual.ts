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
export const command = z.discriminatedUnion("action", [
  z.strictObject({
    ...base,
    action: z.literal("add"),
    date: z.iso.date().refine((s) => !s.startsWith("0000")),
    currency: z.literal("CAD"),
    merchant: text,
    category: text,
    cents: positive,
  }),
  z.strictObject({
    ...existing,
    action: z.literal("edit"),
    reason: text.optional(),
    category: text.optional(),
    cents: positive.optional(),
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
  l: number;
  r: number;
  total: number;
  rows: {
    id: string;
    date: string;
    merchant: string;
    category: string;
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

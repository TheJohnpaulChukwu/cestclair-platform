import { z } from "zod";

const identifierSchema = z.string().regex(/^[a-f0-9]{32}$/);
export const jobIdentitySchema = z.strictObject({
  job: identifierSchema,
  source: identifierSchema,
  attempt: identifierSchema,
});
const envelope = { version: z.literal(1), ...jobIdentitySchema.shape };
const page = z.int().min(1).max(500);
const coordinate = z.int().min(0).max(10000);
const maxEvidenceUnits = 512;
const text = z
  .string()
  .min(1)
  .max(maxEvidenceUnits)
  // JSON Schema counts code points. The wire budget counts UTF-16 code units.
  .refine((value) => value.length <= maxEvidenceUnits)
  .refine(
    (s) => !/[\p{Cs}\p{Cc}]/u.test(s) && /[^\p{White_Space}\uFEFF]/u.test(s),
  )
  .meta({ "x-maxUtf16Units": maxEvidenceUnits });
const tag = z.string().regex(/^[a-zA-Z0-9._-]{1,64}$/);
const issues = z.enum([
  "date",
  "description",
  "amount",
  "direction",
  "currency",
  "layout",
  "conflict",
  "status",
]);
const extractedRowSchema = z.strictObject({
  page,
  confidenceBps: z.int().min(0).max(10000).optional(),
  box: z.array(coordinate).length(4),
  description: text.optional(),
  amount: text.optional(),
  date: text.optional(),
  posted: text.optional(),
  heading: text.optional(),
  currency: text.optional(),
  status: text.optional(),
  originalAmount: text.optional(),
  originalCurrency: text.optional(),
  rate: text.optional(),
  balance: text.optional(),
  issues: z.array(issues).max(8),
});
export const extractionFrameSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...envelope,
    type: z.literal("job"),
    storageKey: identifierSchema,
    format: z.enum(["png", "jpeg", "pdf"]),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("result"),
    pages: page,
    engine: tag,
    layout: tag.optional(),
    accountHint: z.enum(["card", "chequing", "savings", "unknown"]).optional(),
    rows: z.array(extractedRowSchema).min(1).max(1000),
    gaps: z.array(page).max(500),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("error"),
    code: z.enum([
      "unreadable",
      "unsupported",
      "encrypted",
      "limit",
      "timeout",
      "unavailable",
      "no_rows",
    ]),
  }),
]);

/** Structural wire contract. Cross-field and delivery rules are checked separately. */
export const wireSchema = z.toJSONSchema(extractionFrameSchema);

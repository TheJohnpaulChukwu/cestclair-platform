import { z } from "zod";

const id = z.string().regex(/^[a-f0-9]{32}$/);
const identity = z.strictObject({ job: id, source: id, attempt: id });
const envelope = { version: z.literal(1), ...identity.shape };
const page = z.int().min(1).max(500);
const coordinate = z.int().min(0).max(10000);
const text = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (s) => !/[\p{Cs}\p{Cc}]/u.test(s) && /[^\p{White_Space}\uFEFF]/u.test(s),
  );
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
const row = z.strictObject({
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
const message = z.discriminatedUnion("type", [
  z.strictObject({
    ...envelope,
    type: z.literal("job"),
    storageKey: id,
    format: z.enum(["png", "jpeg", "pdf"]),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal("result"),
    pages: page,
    engine: tag,
    layout: tag.optional(),
    accountHint: z.enum(["card", "chequing", "savings", "unknown"]).optional(),
    rows: z.array(row).min(1).max(1000),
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
export const wireSchema = z.toJSONSchema(message);

/** Reject inverted boxes, missing evidence flags and impossible page references. */
function consistent(value: z.infer<typeof message>) {
  if (value.type !== "result") return true;
  const gaps = new Set(value.gaps);
  if (
    gaps.size !== value.gaps.length ||
    value.gaps.some((p) => p > value.pages)
  )
    return false;
  return value.rows.every((r) => {
    const [left = 0, top = 0, right = 0, bottom = 0] = r.box;
    return (
      left < right &&
      top < bottom &&
      r.page <= value.pages &&
      !gaps.has(r.page) &&
      Boolean(r.description || r.amount) &&
      (r.description || r.issues.includes("description")) &&
      (r.amount || r.issues.includes("amount")) &&
      (r.date || r.issues.includes("date")) &&
      (r.heading || r.issues.includes("direction"))
    );
  });
}

/**
 * Check a compact UTF-8 queue frame against trusted delivery metadata.
 * @remarks Never authorizes a lease or financial action. Preserve repeated rows.
 * @throws A fixed error without any document content on invalid input.
 */
export function parseFrame(
  bytes: Uint8Array,
  expected: z.infer<typeof identity>,
  channel: "job" | "reply",
) {
  try {
    if (bytes.byteLength > 1048576) throw Error();
    const raw = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    const obj: unknown = JSON.parse(raw);
    if (JSON.stringify(obj) !== raw) throw Error();
    const m = message.parse(obj);
    if (
      (channel === "job") !== (m.type === "job") ||
      m.job !== expected.job ||
      m.source !== expected.source ||
      m.attempt !== expected.attempt ||
      !consistent(m)
    )
      throw Error();
    return m;
  } catch {
    throw new Error("invalid extraction frame");
  }
}

/**
 * Return the exclusive UTC millisecond cutoff for the original source.
 * @param intakeMs - First intake time, unchanged on retry.
 * @param reviewedMs - Source review completion or discard time.
 * @throws RangeError on invalid or unrepresentable timestamps.
 */
export function originalExpiresAt(intakeMs: number, reviewedMs?: number) {
  const limit = intakeMs + 604800000;
  const end = reviewedMs ?? limit;
  if (
    !Number.isSafeInteger(intakeMs) ||
    intakeMs < 0 ||
    !Number.isSafeInteger(limit) ||
    !Number.isSafeInteger(end) ||
    end < intakeMs
  )
    throw new RangeError("invalid source time");
  return Math.min(end, limit);
}

/** Encode a validated job for a v1 worker, excluding extra request fields. */
export function encodeJob(job: unknown, expected: z.infer<typeof identity>) {
  const bytes = new TextEncoder().encode(JSON.stringify(job));
  parseFrame(bytes, expected, "job");
  return bytes;
}

/** Private source lifecycle. Only the intake service can finalize or delete bytes. */
export interface DocumentStorage {
  /** Finalize under a server-issued key or fail without publishing a partial file. */
  stage(
    key: string,
    bytes: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<{ size: number; digest: string }>;
  /** Remove a source idempotently. Propagate failures for cleanup retry. */
  remove(key: string): Promise<void>;
}

/** Durable transport. The application retains authoritative job and review state. */
export interface ExtractionQueue {
  /** Publish a validated attempt idempotently, resolving only after durable acceptance. */
  publish(frame: Uint8Array): Promise<void>;
  /** Acknowledge only after the handler commits or durably rejects a reply. */
  consume(
    handle: (
      frame: Uint8Array,
      expected: z.infer<typeof identity>,
    ) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void>;
}

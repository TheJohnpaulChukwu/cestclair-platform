import type { z } from "zod";
import {
  extractionFrameSchema,
  type jobIdentitySchema,
} from "./extraction.contract.js";

/** Reject inverted boxes, missing evidence flags and impossible page references. */
function isExtractionFrameConsistent(
  value: z.infer<typeof extractionFrameSchema>,
) {
  if (value.type !== "result") return true;
  const gaps = new Set(value.gaps);
  if (
    gaps.size !== value.gaps.length ||
    value.gaps.some((page) => page > value.pages)
  )
    return false;
  return value.rows.every((row) => {
    const [left = 0, top = 0, right = 0, bottom = 0] = row.box;
    return (
      left < right &&
      top < bottom &&
      row.page <= value.pages &&
      !gaps.has(row.page) &&
      Boolean(row.description || row.amount) &&
      (row.description || row.issues.includes("description")) &&
      (row.amount || row.issues.includes("amount")) &&
      (row.date || row.issues.includes("date")) &&
      (row.heading || row.issues.includes("direction"))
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
  expected: z.infer<typeof jobIdentitySchema>,
  channel: "job" | "reply",
) {
  try {
    if (bytes.byteLength > 1048576) throw Error();
    const raw = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    const decodedPayload: unknown = JSON.parse(raw);
    if (JSON.stringify(decodedPayload) !== raw) throw Error();
    const frame = extractionFrameSchema.parse(decodedPayload);
    if (
      (channel === "job") !== (frame.type === "job") ||
      frame.job !== expected.job ||
      frame.source !== expected.source ||
      frame.attempt !== expected.attempt ||
      !isExtractionFrameConsistent(frame)
    )
      throw Error();
    return frame;
  } catch {
    throw new Error("invalid extraction frame");
  }
}

/** Encode a validated job for a v1 worker, excluding extra request fields. */
export function encodeJob(
  job: unknown,
  expected: z.infer<typeof jobIdentitySchema>,
) {
  const bytes = new TextEncoder().encode(JSON.stringify(job));
  parseFrame(bytes, expected, "job");
  return bytes;
}

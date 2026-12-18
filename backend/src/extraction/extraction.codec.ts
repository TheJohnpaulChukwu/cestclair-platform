import type { z } from "zod";
import { message, type identity } from "./extraction.contract.js";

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

/** Encode a validated job for a v1 worker, excluding extra request fields. */
export function encodeJob(job: unknown, expected: z.infer<typeof identity>) {
  const bytes = new TextEncoder().encode(JSON.stringify(job));
  parseFrame(bytes, expected, "job");
  return bytes;
}

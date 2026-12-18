import { OperationRejectedError } from "../../common/operation-rejected.error.js";

/** Reject values outside the nonnegative safe range before using them as cents or revisions. */
export function safeInteger(value: string | bigint) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new OperationRejectedError("range");
  return n;
}

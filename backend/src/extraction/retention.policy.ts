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

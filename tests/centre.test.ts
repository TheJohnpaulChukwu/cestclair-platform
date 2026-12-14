import { expect, test } from "vitest";
import {
  classify,
  debtEffect,
  reopenDebit,
  reviewExample,
  reviewCount,
} from "../frontend/src/study/centre.js";
import {
  total,
  pairStatus,
  pairChange,
  suggestions,
  post,
  winter,
} from "../frontend/src/study/december.js";
test("an actionable queue counts unpaired verified credits even after the last debit is resolved", () => {
  const pending = pairChange(
    post(winter()),
    "detach",
    "Wrong account",
    undefined,
    true,
  );
  expect(reviewCount(pending)).toBe(2);
  const resolved = classify(pending, 8, "Expense", "Tech", "Receipt checked");
  expect(reviewCount(resolved)).toBe(1);
  expect(suggestions(resolved).map((d) => d.id)).not.toContain(8);
  expect(pairChange(resolved, "relink", "Cannot reuse", 8, true)).toBe(
    resolved,
  );
});
test.each([
  ["Expense", "Household", 79699],
  ["Transfer", "Savings", 29699],
  ["Separate repayment", "DK42", 29699],
] as const)(
  "reclassifies once as %s and restores without losing the prior receipt",
  (kind, target, expected) => {
    const initial = reviewExample();
    expect(reviewCount(initial)).toBe(1);
    expect(classify(initial, 8, kind, target, "")).toBe(initial);
    expect(classify(initial, 12, kind, target, "Verified")).toBe(initial);
    const result = classify(initial, 8, kind, target, "Verified");
    expect(reviewCount(result)).toBe(0);
    expect(total(result.rows)).toBe(expected);
    expect(pairStatus(result).debtEffect).toBe(-50000);
    expect(classify(result, 8, kind, target, "Retry")).toBe(result);
    expect(result.receipt).toBe(initial.receipt);
    const restored = reopenDebit(result, 8);
    expect(total(restored.rows)).toBe(29699);
    expect(reviewCount(restored)).toBe(1);
    expect(restored.events.length).toBe(initial.events.length + 2);
    expect(reopenDebit(restored, 8)).toBe(restored);
  },
);
test("a second repayment needs separate evidence and cannot reuse the current credit", () => {
  const s = reviewExample();
  expect(classify(s, 8, "Separate repayment", "CC71", "Same credit")).toBe(s);
  expect(classify(s, 8, "Unresolved", "", "")).toBe(s);
});
test("second credit changes debt once and reopening reverses only that change", () => {
  const base = reviewExample();
  const result = classify(
    base,
    8,
    "Separate repayment",
    "DK42",
    "Verified statement",
  );
  expect(debtEffect(result)).toBe(-100000);
  expect(debtEffect(reopenDebit(result, 8))).toBe(-50000);
  const another = pairChange(
    result,
    "detach",
    "Wrong account",
    undefined,
    true,
  );
  expect(classify(another, 12, "Separate repayment", "DK42", "Reuse")).toBe(
    another,
  );
  expect(
    classify(another, 12, "Transfer", "Reserve chequing", "Same account"),
  ).toBe(another);
});

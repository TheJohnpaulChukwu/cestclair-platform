import { expect, test } from "vitest";
import {
  createLedgerScenario,
  applyScenarioAction,
  summarizeLedger,
  matchEvidence,
  sumRowAmountsCents,
  buildComparisonSeries,
} from "../src/ui-prototypes/ledger.js";
test("same date and amount do not prove a duplicate", () => {
  const s = createLedgerScenario("Review");
  const m = summarizeLedger(s);
  const match = matchEvidence(0);
  expect(match?.existing.merchant).toBe("Grove Foods");
  expect(match?.incoming.merchant).toBe("Pine Market");
  expect(match?.differences).toEqual(["Merchant", "Account"]);
  expect(matchEvidence(2)?.differences).toEqual([]);
  expect(matchEvidence(1)).toBeUndefined();
  expect(
    summarizeLedger(
      applyScenarioAction(applyScenarioAction(s, "accept", 0), "approve"),
    ).spent,
  ).toBe(m.spent + 9500);
  const excluded = applyScenarioAction(s, "exclude", 0);
  expect(summarizeLedger(excluded).spent).toBe(m.spent);
  expect(applyScenarioAction(excluded, "undo", 0).choices).toEqual(s.choices);
});
test("40-row exercise separates 35 ready from five unresolved and only posts once", () => {
  const s = createLedgerScenario("Batch");
  const ready = applyScenarioAction(s, "upload");
  expect(summarizeLedger(ready).batchRows.length).toBe(35);
  expect(summarizeLedger(ready).held.length).toBe(5);
  expect(summarizeLedger(ready).spent).toBe(summarizeLedger(s).spent);
  const posted = applyScenarioAction(ready, "approve");
  expect(summarizeLedger(posted).spent).toBe(
    summarizeLedger(s).spent +
      sumRowAmountsCents(summarizeLedger(ready).batchRows),
  );
  expect(applyScenarioAction(posted, "approve")).toBe(posted);
  expect(applyScenarioAction(posted, "complete")).toBe(posted);
  const resolved = [0, 1, 2, 3, 4].reduce(
    (prev, i) => applyScenarioAction(prev, "exclude", i),
    posted,
  );
  const done = applyScenarioAction(
    applyScenarioAction(resolved, "approve"),
    "complete",
  );
  expect(summarizeLedger(done).delta).toBe(0);
  expect(applyScenarioAction(done, "undo", 0)).toBe(done);
});
test("current budget is a ceiling and missing history never produces an average", () => {
  expect(new Set(buildComparisonSeries("Budget", 360000))).toEqual(
    new Set([360000]),
  );
  expect(buildComparisonSeries("Three months", 360000, [])).toBeUndefined();
  expect(
    buildComparisonSeries("Three months", 360000, [[1], [2], [3]]),
  ).toBeUndefined();
  expect(buildComparisonSeries("Three months", 360000)?.length).toBe(19);
});
test("drafts stay out of totals, partial approvals reconcile and completion is separate", () => {
  const staged = applyScenarioAction(createLedgerScenario("Batch"), "upload");
  const draft = applyScenarioAction(staged, "accept", 0);
  expect(summarizeLedger(draft).spent).toBe(236000);
  expect(summarizeLedger(draft).preview).toBe(42400);
  const first = applyScenarioAction(staged, "approve");
  const partial = applyScenarioAction(first, "accept", 0);
  expect(summarizeLedger(partial).spent).toBe(268900);
  const all = [1, 2, 3, 4].reduce(
    (s, i) => applyScenarioAction(s, i % 2 ? "accept" : "exclude", i),
    partial,
  );
  expect(applyScenarioAction(all, "complete")).toBe(all);
  const approved = applyScenarioAction(all, "approve");
  expect(applyScenarioAction(approved, "approve")).toBe(approved);
  expect(summarizeLedger(approved)).toMatchObject({
    spent: 287900,
    left: 72100,
    received: 40,
    included: 38,
    excluded: 2,
    impact: 51900,
    opening: 124000,
  });
  expect(approved.completed).toBe(false);
  expect(applyScenarioAction(approved, "complete").completed).toBe(true);
});

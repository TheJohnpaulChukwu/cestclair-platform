import { expect, test } from "vitest";
import {
  start,
  change,
  summarize,
  matchEvidence,
  sum,
  reference,
} from "../frontend/src/study/ledger.js";
test("same date and amount do not prove a duplicate", () => {
  const s = start("Review");
  const m = summarize(s);
  const match = matchEvidence(0);
  expect(match?.existing.merchant).toBe("Grove Foods");
  expect(match?.incoming.merchant).toBe("Pine Market");
  expect(match?.differences).toEqual(["Merchant", "Account"]);
  expect(matchEvidence(2)?.differences).toEqual([]);
  expect(matchEvidence(1)).toBeUndefined();
  expect(summarize(change(change(s, "accept", 0), "approve")).spent).toBe(
    m.spent + 9500,
  );
  const excluded = change(s, "exclude", 0);
  expect(summarize(excluded).spent).toBe(m.spent);
  expect(change(excluded, "undo", 0).choices).toEqual(s.choices);
});
test("40-row exercise separates 35 ready from five unresolved and only posts once", () => {
  const s = start("Batch");
  const ready = change(s, "upload");
  expect(summarize(ready).batchRows.length).toBe(35);
  expect(summarize(ready).held.length).toBe(5);
  expect(summarize(ready).spent).toBe(summarize(s).spent);
  const posted = change(ready, "approve");
  expect(summarize(posted).spent).toBe(
    summarize(s).spent + sum(summarize(ready).batchRows),
  );
  expect(change(posted, "approve")).toBe(posted);
  expect(change(posted, "complete")).toBe(posted);
  const resolved = [0, 1, 2, 3, 4].reduce(
    (prev, i) => change(prev, "exclude", i),
    posted,
  );
  const done = change(change(resolved, "approve"), "complete");
  expect(summarize(done).delta).toBe(0);
  expect(change(done, "undo", 0)).toBe(done);
});
test("current budget is a ceiling and missing history never produces an average", () => {
  expect(new Set(reference("Budget", 360000))).toEqual(new Set([360000]));
  expect(reference("Three months", 360000, [])).toBeUndefined();
  expect(reference("Three months", 360000, [[1], [2], [3]])).toBeUndefined();
  expect(reference("Three months", 360000)?.length).toBe(19);
});
test("drafts stay out of totals, partial approvals reconcile and completion is separate", () => {
  const staged = change(start("Batch"), "upload");
  const draft = change(staged, "accept", 0);
  expect(summarize(draft).spent).toBe(236000);
  expect(summarize(draft).preview).toBe(42400);
  const first = change(staged, "approve");
  const partial = change(first, "accept", 0);
  expect(summarize(partial).spent).toBe(268900);
  const all = [1, 2, 3, 4].reduce(
    (s, i) => change(s, i % 2 ? "accept" : "exclude", i),
    partial,
  );
  expect(change(all, "complete")).toBe(all);
  const approved = change(all, "approve");
  expect(change(approved, "approve")).toBe(approved);
  expect(summarize(approved)).toMatchObject({
    spent: 287900,
    left: 72100,
    received: 40,
    included: 38,
    excluded: 2,
    impact: 51900,
    opening: 124000,
  });
  expect(approved.completed).toBe(false);
  expect(change(approved, "complete").completed).toBe(true);
});

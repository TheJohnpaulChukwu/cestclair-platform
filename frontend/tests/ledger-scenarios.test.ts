import { test, expect } from "vitest";
import {
  summarizeLedger,
  createLedgerScenario,
  applyScenarioAction,
  summarizeGroceries,
  calculateSpendingTrend,
} from "../src/ui-prototypes/ledger.js";
test.each([
  ["Ordinary", 0],
  ["Review", 2],
  ["Repair", 4],
] as const)("reconciles %s without counting exceptions", (name, count) => {
  const s = createLedgerScenario(name),
    m = summarizeLedger(s);
  expect(m.held.length).toBe(count);
  expect(m.pending).toBe(8500);
  expect(m.income).toBe(480000);
  expect(m.left).toBe(name === "Repair" ? -12000 : 124000);
  expect(m.forecast).toBe(name === "Repair" ? 3000 : 120000);
  expect(m.reserved).toBe(name === "Repair" ? 105000 : 124000);
  expect(m.delta).toBe(name === "Repair" ? -161000 : -25000);
  expect(m.purchases).toBe(name === "Repair" ? 164000 : 28000);
  expect(calculateSpendingTrend(m.rows).at(-1)).toBe(m.spent);
  expect(summarizeGroceries(m.rows)).toMatchObject({
    current: 42000,
    prior: 32500,
  });
});
test("only explicit completion after decisions resets comparison", () => {
  const s = createLedgerScenario("Review");
  expect(applyScenarioAction(s, "complete")).toBe(s);
  const one = applyScenarioAction(s, "exclude", 0);
  expect(summarizeLedger(one).delta).toBe(-25000);
  expect(applyScenarioAction(one, "accept", 0)).toBe(one);
  const two = applyScenarioAction(
    applyScenarioAction(one, "accept", 1),
    "approve",
  );
  expect(summarizeLedger(two).delta).toBe(-27800);
  expect(summarizeLedger(two).forecast).toBe(120000);
  expect(summarizeLedger(applyScenarioAction(two, "complete")).delta).toBe(0);
});
test("sample upload after completion is new work and does not count twice", () => {
  let s = applyScenarioAction(createLedgerScenario("Ordinary"), "complete");
  s = applyScenarioAction(s, "upload");
  expect(summarizeLedger(s).delta).toBe(0);
  s = applyScenarioAction(s, "approve");
  expect(summarizeLedger(s).delta).toBe(-5500);
  expect(summarizeLedger(applyScenarioAction(s, "complete")).delta).toBe(0);
  expect(
    summarizeLedger(
      applyScenarioAction(
        applyScenarioAction(createLedgerScenario("Ordinary"), "upload"),
        "approve",
      ),
    ).delta,
  ).toBe(-30500);
  expect(applyScenarioAction(applyScenarioAction(s, "upload"), "approve")).toBe(
    s,
  );
});
test("a confirmed internet bill is part of Other, never deducted twice", () => {
  const m = summarizeLedger(createLedgerScenario("Repair"));
  expect(m.committed).toBe(12000);
  expect(m.flexible).toBe(93000);
  expect(m.flexible + m.committed).toBe(m.reserved);
  expect(m.forecast).toBe(3000);
});

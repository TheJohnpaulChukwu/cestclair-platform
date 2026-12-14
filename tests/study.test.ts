import { test, expect } from "vitest";
import {
  summarize,
  start,
  change,
  grocery,
  trend,
} from "../frontend/src/study/ledger.js";
test.each([
  ["Ordinary", 0],
  ["Review", 2],
  ["Repair", 4],
] as const)("reconciles %s without counting exceptions", (name, count) => {
  const s = start(name),
    m = summarize(s);
  expect(m.held.length).toBe(count);
  expect(m.pending).toBe(8500);
  expect(m.income).toBe(480000);
  expect(m.left).toBe(name === "Repair" ? -12000 : 124000);
  expect(m.forecast).toBe(name === "Repair" ? 3000 : 120000);
  expect(m.reserved).toBe(name === "Repair" ? 105000 : 124000);
  expect(m.delta).toBe(name === "Repair" ? -161000 : -25000);
  expect(m.purchases).toBe(name === "Repair" ? 164000 : 28000);
  expect(trend(m.rows).at(-1)).toBe(m.spent);
  expect(grocery(m.rows)).toMatchObject({ current: 42000, prior: 32500 });
});
test("only explicit completion after decisions resets comparison", () => {
  const s = start("Review");
  expect(change(s, "complete")).toBe(s);
  const one = change(s, "exclude", 0);
  expect(summarize(one).delta).toBe(-25000);
  expect(change(one, "accept", 0)).toBe(one);
  const two = change(change(one, "accept", 1), "approve");
  expect(summarize(two).delta).toBe(-27800);
  expect(summarize(two).forecast).toBe(120000);
  expect(summarize(change(two, "complete")).delta).toBe(0);
});
test("sample upload after completion is new work and does not count twice", () => {
  let s = change(start("Ordinary"), "complete");
  s = change(s, "upload");
  expect(summarize(s).delta).toBe(0);
  s = change(s, "approve");
  expect(summarize(s).delta).toBe(-5500);
  expect(summarize(change(s, "complete")).delta).toBe(0);
  expect(
    summarize(change(change(start("Ordinary"), "upload"), "approve")).delta,
  ).toBe(-30500);
  expect(change(change(s, "upload"), "approve")).toBe(s);
});
test("a confirmed internet bill is part of Other, never deducted twice", () => {
  const m = summarize(start("Repair"));
  expect(m.committed).toBe(12000);
  expect(m.flexible).toBe(93000);
  expect(m.flexible + m.committed).toBe(m.reserved);
  expect(m.forecast).toBe(3000);
});

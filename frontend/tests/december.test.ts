import { expect, test } from "vitest";
import {
  createDecemberScenario,
  pairChange,
  pairStatus,
  suggestions,
  correctionReason,
  postScenarioBatch,
  correctScenarioTransaction,
  calculateScenarioTotalCents,
  parseScenarioAmountCents,
} from "../src/ui-prototypes/december.js";
test("replace a pending estimate, link both repayment legs and skip overlap", () => {
  const before = createDecemberScenario();
  const after = postScenarioBatch(before);
  expect(calculateScenarioTotalCents(before.rows)).toBe(8000);
  expect(calculateScenarioTotalCents(after.rows)).toBe(29699);
  expect(after.rows.filter((r) => r.merchant === "Apple")).toHaveLength(1);
  expect(postScenarioBatch(after)).toBe(after);
  expect(after.rows.filter((r) => r.kind === "Repayment")).toHaveLength(1);
  expect(after.rows.find((r) => r.kind === "Refund")?.amount).toBe(-4900);
});
test("corrections keep history and preserve refund direction", () => {
  const state = postScenarioBatch(createDecemberScenario());
  const edited = correctScenarioTransaction(state, 9, 4500, "Tech", "Receipt");
  expect(calculateScenarioTotalCents(edited.rows)).toBe(30099);
  expect(calculateScenarioTotalCents(state.rows)).toBe(29699);
  expect(edited.events.at(-1)?.reason).toBe("Receipt");
  expect(correctScenarioTransaction(state, 7, 900, "Tech", "Wrong leg")).toBe(
    state,
  );
  expect(parseScenarioAmountCents("0.001")).toBeUndefined();
  expect(parseScenarioAmountCents("84.99")).toBe(8499);
});
test("category edits log automatically but amount changes require an explanation", () => {
  const s = postScenarioBatch(createDecemberScenario());
  const edited = correctScenarioTransaction(s, 6, 24900, "Household", "");
  expect(edited.events.at(-1)?.reason).toBe("Category changed");
  expect(calculateScenarioTotalCents(edited.rows)).toBe(
    calculateScenarioTotalCents(s.rows),
  );
  expect(correctScenarioTransaction(s, 6, 21900, "Household", "  ")).toBe(s);
});
test("unlink and relink preserve evidence, other edits and spending", () => {
  const before = correctScenarioTransaction(
    postScenarioBatch(createDecemberScenario()),
    9,
    4500,
    "Tech",
    "Receipt",
  );
  const empty = createDecemberScenario();
  expect(pairChange(empty, "unlink", "Mismatch")).toBe(empty);
  expect(pairChange(before, "unlink", "  ")).toBe(before);
  const held = pairChange(before, "unlink", "Different transfers");
  expect(pairStatus(held)).toMatchObject({ outstanding: 2, debtEffect: null });
  expect(calculateScenarioTotalCents(held.rows)).toBe(30099);
  expect(pairChange(held, "unlink", "Retry")).toBe(held);
  expect(correctScenarioTransaction(held, 7, 50000, "Other", "Bad edit")).toBe(
    held,
  );
  expect(pairChange(held, "relink", "")).toBe(held);
  const linked = pairChange(held, "relink", "Checked both references", 8, true);
  expect(pairStatus(linked)).toMatchObject({
    outstanding: 0,
    debtEffect: -50000,
  });
  expect(calculateScenarioTotalCents(linked.rows)).toBe(30099);
  expect(linked.receipt).toBe(before.receipt);
  expect(linked.receipt?.after).toBe(29699);
  expect(linked.rows).toEqual(before.rows);
  expect(linked.events.slice(-2).map((e) => e.reason)).toEqual([
    "Different transfers",
    "Checked both references",
  ]);
  expect(pairChange(linked, "relink", "Retry")).toBe(linked);
});
test("verified credit survives incorrect funding and rematching never pays twice", () => {
  const initial = postScenarioBatch(createDecemberScenario());
  expect(pairChange(initial, "detach", "Wrong bank")).toBe(initial);
  const separate = pairChange(
    initial,
    "detach",
    "Verified issuer",
    undefined,
    true,
  );
  expect(pairStatus(separate)).toMatchObject({
    outstanding: 1,
    debtEffect: -50000,
    held: true,
  });
  expect(suggestions(separate).map((d) => d.id)).toEqual([12, 13]);
  expect(pairChange(separate, "relink", "Already allocated", 14, true)).toBe(
    separate,
  );
  expect(pairChange(separate, "relink", "Bad amount", 15, true)).toBe(separate);
  expect(pairChange(separate, "relink", "No verification", 12, false)).toBe(
    separate,
  );
  const linked = pairChange(separate, "relink", "Reference matched", 12, true);
  expect(pairStatus(linked)).toMatchObject({
    held: false,
    debtEffect: -50000,
    outstanding: 1,
    detached: [8],
    funding: 12,
  });
  expect(calculateScenarioTotalCents(linked.rows)).toBe(29699);
  expect(linked.receipt).toBe(initial.receipt);
  expect(pairChange(linked, "relink", "Retry", 12, true)).toBe(linked);
  const held = pairChange(linked, "unlink", "Disputed");
  expect(pairStatus(held)).toMatchObject({ debtEffect: null, outstanding: 3 });
  expect(
    pairStatus(pairChange(held, "relink", "Rechecked", 8, true)),
  ).toMatchObject({ detached: [12], funding: 8, debtEffect: -50000 });
});
test("preset reasons support notes and Other needs an explanation", () => {
  expect(correctionReason("Other", "  ")).toBe("");
  expect(correctionReason("Statement checked", "  exact ")).toBe(
    "Statement checked · exact",
  );
  expect(correctionReason("Wrong account", "")).toBe("Wrong account");
});

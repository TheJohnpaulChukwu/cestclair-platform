import { seed } from "../support/seed.js";
import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { isolated, principal } from "../support/manual-fixture.js";
import { calculateSavingsGoalProgress } from "../../../shared/contracts/goals.js";
test(
  "shared transfers cannot be assigned twice, shrink below assigned funds or predate a goal",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal),
        month = "2026-12",
        g = {
          id: id(),
          name: "House",
          start: "2026-12-01",
          opening: 100,
          target: 10001,
          monthly: 500,
          deadline: "2027-01",
          priority: 1,
          archived: false,
        },
        h = { ...g, id: id(), name: "Trip" };
      const op = (rev: number, data: object) =>
        l.applyFinancialPlanChange({ key: id(), month, rev, ...data });
      await op(0, { action: "goal", goal: g });
      await op(1, { action: "goal", goal: h });
      const transfer = (kind: string) =>
        l.submitTransactionCommand({
          key: id(),
          date: "2026-12-10",
          action: "add",
          kind,
          merchant: "Example",
          currency: "CAD",
          cents: 1000,
          category: "Savings",
        });
      const t = await transfer("contribution"),
        w = await transfer("withdrawal");
      const assign = (event: string, a: number, b: number) => ({
        action: "assign",
        basis: { l: 2, r: event === t.id ? 4 : 5 },
        event,
        parts: [
          { goal: g.id, cents: a },
          { goal: h.id, cents: b },
        ],
      });
      await expect(op(2, assign(t.id, 501, 500))).rejects.toThrow("invalid");
      await op(2, assign(t.id, 500, 500));
      await expect(
        l.submitTransactionCommand({
          action: "edit",
          key: id(),
          id: t.id,
          rev: 1,
          cents: 999,
          reason: "Test",
        }),
      ).rejects.toThrow("invalid");
      await op(3, assign(w.id, 100, 100));
      await expect(
        op(4, { action: "goal", goal: { ...g, start: "2026-12-12" } }),
      ).rejects.toThrow("invalid");
      const plans = (await l.getLedgerSnapshot()).plans!;
      expect(calculateSavingsGoalProgress(plans, g, month)).toMatchObject({
        balance: 500,
        remaining: 9501,
        required: 4751,
      });
      expect(calculateSavingsGoalProgress(plans, g, "2027-02").late).toBe(true);
      expect(
        calculateSavingsGoalProgress(
          plans,
          { ...g, deadline: undefined },
          month,
        ).required,
      ).toBeNull();
    }, true),
  30000,
);
test(
  "an omitted archived allocation cannot be erased by replacing the split",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);

      await seed(l);
      const month = "2026-12",
        v = await l.getLedgerSnapshot(),
        goal = v.plans!.goals![0]!,
        event = v.rows.find((x) => x.kind === "contribution")!.id;
      await l.applyFinancialPlanChange({
        action: "goal",
        rev: v.plans!.rev,
        month,
        key: id(),
        goal: { ...goal, archived: true },
      });
      const held = await l.getLedgerSnapshot();
      await expect(
        l.applyFinancialPlanChange({
          action: "assign",
          event,
          key: id(),
          month,
          rev: held.plans!.rev,
          basis: { l: held.l, r: held.r },
          parts: [],
        }),
      ).rejects.toThrow("invalid");
      expect(await l.getLedgerSnapshot()).toEqual(held);
    }),
  30000,
);
test(
  "releasing a prior allocation requires a specific explicit decision",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);

      await seed(l);
      const v = await l.getLedgerSnapshot(),
        goal = v.plans!.goals![0]!,
        event = v.rows.find((x) => x.kind === "contribution")!.id;
      const change = {
        action: "assign",
        event,
        key: id(),
        month: "2026-12",
        rev: v.plans!.rev,
        basis: { l: v.l, r: v.r },
        parts: [],
      };
      await expect(l.applyFinancialPlanChange(change)).rejects.toThrow(
        "invalid",
      );
      await expect(
        l.applyFinancialPlanChange({ ...change, release: [id()] }),
      ).rejects.toThrow("invalid");
      expect(await l.getLedgerSnapshot()).toEqual(v);
      const accepted = { ...change, release: [goal.id] };
      const result = await l.applyFinancialPlanChange(accepted);
      expect(await l.applyFinancialPlanChange(accepted)).toEqual(result);
      const after = await l.getLedgerSnapshot();
      expect(after.plans!.assignments?.[event]?.parts).toEqual([]);
      expect(after.savings).toBe(v.savings);
    }),
  30000,
);

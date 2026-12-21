import { seedFinancialWorkspace } from "../support/financial-workspace.seed.js";
import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { calculateSavingsGoalProgress } from "../../../shared/contracts/goals.js";
test(
  "shared transfers cannot be assigned twice, shrink below assigned funds or predate a goal",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId),
        month = "2026-12",
        firstGoal = {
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
        secondGoal = { ...firstGoal, id: id(), name: "Trip" };
      const applyPlanCommand = (rev: number, data: object) =>
        ledger.applyFinancialPlanChange({ key: id(), month, rev, ...data });
      await applyPlanCommand(0, { action: "goal", goal: firstGoal });
      await applyPlanCommand(1, { action: "goal", goal: secondGoal });
      const transfer = (kind: string) =>
        ledger.submitTransactionCommand({
          key: id(),
          date: "2026-12-10",
          action: "add",
          kind,
          merchant: "Example",
          currency: "CAD",
          cents: 1000,
          category: "Savings",
        });
      const contribution = await transfer("contribution"),
        withdrawal = await transfer("withdrawal");
      const assign = (
        event: string,
        firstGoalCents: number,
        secondGoalCents: number,
      ) => ({
        action: "assign",
        basis: { l: 2, r: event === contribution.id ? 4 : 5 },
        event,
        parts: [
          { goal: firstGoal.id, cents: firstGoalCents },
          { goal: secondGoal.id, cents: secondGoalCents },
        ],
      });
      await expect(
        applyPlanCommand(2, assign(contribution.id, 501, 500)),
      ).rejects.toThrow("invalid");
      await applyPlanCommand(2, assign(contribution.id, 500, 500));
      await expect(
        ledger.submitTransactionCommand({
          action: "edit",
          key: id(),
          id: contribution.id,
          rev: 1,
          cents: 999,
          reason: "Test",
        }),
      ).rejects.toThrow("invalid");
      await applyPlanCommand(3, assign(withdrawal.id, 100, 100));
      await expect(
        applyPlanCommand(4, {
          action: "goal",
          goal: { ...firstGoal, start: "2026-12-12" },
        }),
      ).rejects.toThrow("invalid");
      const plans = (await ledger.getLedgerSnapshot()).plans!;
      expect(
        calculateSavingsGoalProgress(plans, firstGoal, month),
      ).toMatchObject({
        balance: 500,
        remaining: 9501,
        required: 4751,
      });
      expect(
        calculateSavingsGoalProgress(plans, firstGoal, "2027-02").late,
      ).toBe(true);
      expect(
        calculateSavingsGoalProgress(
          plans,
          { ...firstGoal, deadline: undefined },
          month,
        ).required,
      ).toBeNull();
    }, true),
  30000,
);
test(
  "an omitted archived allocation cannot be erased by replacing the split",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId);

      await seedFinancialWorkspace(ledger);
      const month = "2026-12",
        snapshot = await ledger.getLedgerSnapshot(),
        goal = snapshot.plans!.goals![0]!,
        event = snapshot.rows.find((x) => x.kind === "contribution")!.id;
      await ledger.applyFinancialPlanChange({
        action: "goal",
        rev: snapshot.plans!.rev,
        month,
        key: id(),
        goal: { ...goal, archived: true },
      });
      const held = await ledger.getLedgerSnapshot();
      await expect(
        ledger.applyFinancialPlanChange({
          action: "assign",
          event,
          key: id(),
          month,
          rev: held.plans!.rev,
          basis: { l: held.l, r: held.r },
          parts: [],
        }),
      ).rejects.toThrow("invalid");
      expect(await ledger.getLedgerSnapshot()).toEqual(held);
    }),
  30000,
);
test(
  "releasing a prior allocation requires a specific explicit decision",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId);

      await seedFinancialWorkspace(ledger);
      const snapshot = await ledger.getLedgerSnapshot(),
        goal = snapshot.plans!.goals![0]!,
        event = snapshot.rows.find((x) => x.kind === "contribution")!.id;
      const change = {
        action: "assign",
        event,
        key: id(),
        month: "2026-12",
        rev: snapshot.plans!.rev,
        basis: { l: snapshot.l, r: snapshot.r },
        parts: [],
      };
      await expect(ledger.applyFinancialPlanChange(change)).rejects.toThrow(
        "invalid",
      );
      await expect(
        ledger.applyFinancialPlanChange({ ...change, release: [id()] }),
      ).rejects.toThrow("invalid");
      expect(await ledger.getLedgerSnapshot()).toEqual(snapshot);
      const accepted = { ...change, release: [goal.id] };
      const result = await ledger.applyFinancialPlanChange(accepted);
      expect(await ledger.applyFinancialPlanChange(accepted)).toEqual(result);
      const after = await ledger.getLedgerSnapshot();
      expect(after.plans!.assignments?.[event]?.parts).toEqual([]);
      expect(after.savings).toBe(snapshot.savings);
    }),
  30000,
);

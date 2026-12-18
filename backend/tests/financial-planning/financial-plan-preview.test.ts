import { expect, test } from "vitest";
import { randomUUID as id } from "node:crypto";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { seedFinancialWorkspace } from "../support/financial-workspace.seed.js";
import {
  calculateFinancialForecast,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
test(
  "approval is bound to ledger and plan inputs and exact retry replays",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId),
        secondLedger = new LedgerService(connect(), ownerId),
        month = "2026-12";
      await seedFinancialWorkspace(primaryLedger);
      const snapshot = await primaryLedger.getLedgerSnapshot(),
        next = resolveMonthlyPlan(snapshot.plans!, month);
      next.budget.lines.find((x) => x.name === "Dining")!.cents = 40000;
      expect(calculateFinancialForecast(next, snapshot.rows).projected).toBe(
        115000,
      );
      const cmd = {
        key: id(),
        month,
        rev: snapshot.plans!.rev,
        action: "apply",
        next,
      };
      await secondLedger.submitTransactionCommand({
        key: id(),
        action: "add",
        category: "Dining",
        planRev: snapshot.plans!.rev,
        planMonth: month,
        categoryId: next.budget.lines.find((x) => x.name === "Dining")!.id,
        currency: "CAD",
        date: month + "-12",
        merchant: "Surprise",
        cents: 80000,
      });
      await expect(primaryLedger.applyFinancialPlanChange(cmd)).rejects.toThrow(
        "invalid",
      );
      await expect(
        primaryLedger.applyFinancialPlanChange({
          ...cmd,
          basis: { l: snapshot.l, r: snapshot.r },
        }),
      ).rejects.toThrow("conflict");
      const fresh = await primaryLedger.getLedgerSnapshot();
      expect(fresh.plans!.rev).toBe(snapshot.plans!.rev);
      expect(calculateFinancialForecast(next, fresh.rows).projected).toBe(
        60000,
      );
      const approved = { ...cmd, basis: { l: fresh.l, r: fresh.r } };
      const saved = await primaryLedger.applyFinancialPlanChange(approved);
      await expect(
        secondLedger.applyFinancialPlanChange({ ...approved, key: id() }),
      ).rejects.toThrow("conflict");
      expect(await secondLedger.applyFinancialPlanChange(approved)).toEqual(
        saved,
      );
    }),
  30000,
);
test(
  "a stale category selection cannot bind to a renamed line",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(ledger);
      const r = (await ledger.getLedgerSnapshot()).rows[0]!;
      await expect(
        ledger.submitTransactionCommand({
          key: id(),
          action: "edit",
          category: "Home",
          rev: r.rev,
          id: r.id,
          planRev: 0,
        }),
      ).rejects.toThrow("conflict");
    }),
  30000,
);

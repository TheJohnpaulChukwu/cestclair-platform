import { expect, test } from "vitest";
import { randomUUID as id } from "node:crypto";
import { isolated, principal } from "../support/manual-fixture.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { seed } from "../support/seed.js";
import {
  calculateFinancialForecast,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
test(
  "approval is bound to ledger and plan inputs and exact retry replays",
  () =>
    isolated(async (_, connect) => {
      const a = new LedgerService(connect(), principal),
        b = new LedgerService(connect(), principal),
        month = "2026-12";
      await seed(a);
      const v = await a.getLedgerSnapshot(),
        next = resolveMonthlyPlan(v.plans!, month);
      next.budget.lines.find((x) => x.name === "Dining")!.cents = 40000;
      expect(calculateFinancialForecast(next, v.rows).projected).toBe(115000);
      const cmd = {
        key: id(),
        month,
        rev: v.plans!.rev,
        action: "apply",
        next,
      };
      await b.submitTransactionCommand({
        key: id(),
        action: "add",
        category: "Dining",
        planRev: v.plans!.rev,
        planMonth: month,
        categoryId: next.budget.lines.find((x) => x.name === "Dining")!.id,
        currency: "CAD",
        date: month + "-12",
        merchant: "Surprise",
        cents: 80000,
      });
      await expect(a.applyFinancialPlanChange(cmd)).rejects.toThrow("invalid");
      await expect(
        a.applyFinancialPlanChange({ ...cmd, basis: { l: v.l, r: v.r } }),
      ).rejects.toThrow("conflict");
      const fresh = await a.getLedgerSnapshot();
      expect(fresh.plans!.rev).toBe(v.plans!.rev);
      expect(calculateFinancialForecast(next, fresh.rows).projected).toBe(
        60000,
      );
      const approved = { ...cmd, basis: { l: fresh.l, r: fresh.r } };
      const saved = await a.applyFinancialPlanChange(approved);
      await expect(
        b.applyFinancialPlanChange({ ...approved, key: id() }),
      ).rejects.toThrow("conflict");
      expect(await b.applyFinancialPlanChange(approved)).toEqual(saved);
    }),
  30000,
);
test(
  "a stale category selection cannot bind to a renamed line",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);
      await seed(l);
      const r = (await l.getLedgerSnapshot()).rows[0]!;
      await expect(
        l.submitTransactionCommand({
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

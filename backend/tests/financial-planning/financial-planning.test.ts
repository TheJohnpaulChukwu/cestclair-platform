import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { calculateFinancialForecast } from "../../../shared/contracts/financial-planning.js";
test(
  "profile changes preserve snapshots, serialize concurrent adjustments and replay safely",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId),
        month = "2026-12",
        key = id(),
        lines = [
          { id: id(), name: "Dining", cents: 50000 },
          { id: id(), name: "Food", cents: 10000 },
        ],
        profile = { id: id(), name: "Normal", kind: "budget" as const, lines };
      const first = { key, rev: 0, month, action: "save", profile };
      await ledger.applyFinancialPlanChange(first);
      await ledger.applyFinancialPlanChange(first);
      await expect(
        ledger.applyFinancialPlanChange({ ...first, month: "2027-01" }),
      ).rejects.toThrow("conflict");
      const op = (rev: number, action: string, data = {}) =>
        ledger.applyFinancialPlanChange({
          key: id(),
          month,
          rev,
          action,
          ...data,
        });
      await op(1, "open");
      await op(2, "save", {
        profile: { ...profile, lines: [] },
        month: "2027-01",
      });
      await op(3, "open", { month: "2027-01" });
      const p = (await ledger.getLedgerSnapshot()).plans!;
      expect(p.months[month]?.budget.lines).toEqual(lines);
      expect(p.months["2027-01"]?.budget.lines).toEqual([]);
      const next = {
        budget: {
          ...profile,
          lines: lines.map((r, i) => ({ ...r, cents: i ? 5000 : 55000 })),
        },
        income: {
          kind: "income" as const,
          id: id(),
          name: "Pay",
          lines: [{ id: id(), name: "Salary", cents: 300000 }],
        },
      };
      const result = await Promise.allSettled([
        op(4, "apply", { next, basis: { l: 0, r: 4 } }),
        op(4, "apply", { next, basis: { l: 0, r: 4 } }),
      ]);
      expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      await expect(op(5, "retire", { id: profile.id })).rejects.toThrow(
        "invalid",
      );
      const other = { ...profile, id: id(), name: "Lean" };
      await op(5, "save", { profile: other });
      await op(6, "default", { id: other.id, month: "2027-02" });
      await op(7, "retire", { id: profile.id });
      expect((await ledger.getLedgerSnapshot()).plans?.months[month]).toEqual(
        next,
      );
      const rows = [
        { kind: "income" as const, category: "Pay", cents: 100000 },
        { kind: "purchase" as const, category: "Dining", cents: 55000 },
      ];
      expect(
        calculateFinancialForecast({ ...next, budget: profile }, rows),
      ).toMatchObject({
        projected: 235000,
        recorded: 45000,
      });
      expect(calculateFinancialForecast(next, rows).projected).toBe(240000);
    }, true),
  30000,
);

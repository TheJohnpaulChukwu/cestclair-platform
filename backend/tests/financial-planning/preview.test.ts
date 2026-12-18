import { expect, test } from "vitest";
import { randomUUID as id } from "node:crypto";
import { isolated, principal } from "../support/manual-fixture.js";
import { Ledger } from "../../src/ledger/ledger.service.js";
import { seed } from "../support/seed.js";
import {
  calculateFinancialForecast,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
test(
  "approval is bound to ledger and plan inputs and exact retry replays",
  () =>
    isolated(async (_, connect) => {
      const a = new Ledger(connect(), principal),
        b = new Ledger(connect(), principal),
        month = "2026-12";
      await seed(a);
      const v = await a.read(),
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
      await b.write({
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
      await expect(a.plan(cmd)).rejects.toThrow("invalid");
      await expect(
        a.plan({ ...cmd, basis: { l: v.l, r: v.r } }),
      ).rejects.toThrow("conflict");
      const fresh = await a.read();
      expect(fresh.plans!.rev).toBe(v.plans!.rev);
      expect(calculateFinancialForecast(next, fresh.rows).projected).toBe(
        60000,
      );
      const approved = { ...cmd, basis: { l: fresh.l, r: fresh.r } };
      const saved = await a.plan(approved);
      await expect(b.plan({ ...approved, key: id() })).rejects.toThrow(
        "conflict",
      );
      expect(await b.plan(approved)).toEqual(saved);
    }),
  30000,
);
test(
  "a stale category selection cannot bind to a renamed line",
  () =>
    isolated(async (_, connect) => {
      const l = new Ledger(connect(), principal);
      await seed(l);
      const r = (await l.read()).rows[0]!;
      await expect(
        l.write({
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

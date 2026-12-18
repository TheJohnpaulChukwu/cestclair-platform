import { test, expect } from "vitest";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { isolated, principal } from "../support/manual-fixture.js";
import { seed } from "../support/seed.js";
import {
  calculateFinancialForecast,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
test(
  "rehearsal persists December and matches hand totals after replacing the client pool",
  () =>
    isolated(async (_, connect) => {
      const first = connect();
      await seed(new LedgerService(first, principal));
      await first.end();
      const v = await new LedgerService(
        connect(),
        principal,
      ).getLedgerSnapshot();
      expect(v.rows.length).toBe(11);
      expect(
        calculateFinancialForecast(
          resolveMonthlyPlan(v.plans!, "2026-12"),
          v.rows,
        ),
      ).toMatchObject({
        budget: 360000,
        spent: 236000,
        income: 480000,
        left: 124000,
        projected: 120000,
      });
      expect(v.savings).toBe(75000);
    }),
  30000,
);

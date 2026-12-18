import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { isolated, principal } from "../support/manual-fixture.js";
import { seed } from "../support/seed.js";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
} from "../../../shared/contracts/financial-planning.js";
import { migrate } from "../../src/infrastructure/database/schema.migrations.js";
const month = "2026-12";
test(
  "renames and reusing a label preserve refund and purchase identity through edit and undo",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);
      await seed(l);
      const v = await l.getLedgerSnapshot(),
        pair = resolveMonthlyPlan(v.plans!, month);
      const groceries = pair.budget.lines.find((x) => x.name === "Groceries")!;
      groceries.name = "Market";
      pair.budget.lines.push({ id: id(), name: "Groceries", cents: 0 });
      expect(
        calculateFinancialForecast(pair, v.rows).lines.find(
          (x) => x.name === "Market",
        )?.spent,
      ).toBe(38000);
      await l.applyFinancialPlanChange({
        key: id(),
        action: "apply",
        month,
        rev: v.plans!.rev,
        basis: { l: v.l, r: v.r },
        next: pair,
      });
      const total = async () =>
        calculateFinancialForecast(
          pair,
          (await l.getLedgerSnapshot()).rows,
        ).lines.find((x) => x.name === "Market")?.spent;
      expect(await total()).toBe(38000);
      const old = v.rows.find((x) => x.kind === "refund")!;
      const t = await l.submitTransactionCommand({
        key: id(),
        id: old.id,
        action: "edit",
        rev: 1,
        category: "Groceries",
        planMonth: month,
        planRev: v.plans!.rev + 1,
        categoryId: pair.budget.lines.at(-1)!.id,
      });
      expect(await total()).toBe(42000);
      await l.submitTransactionCommand({
        key: id(),
        id: old.id,
        action: "undo",
        operation: t.key,
        reason: "Test",
        rev: 2,
      });
      expect(await total()).toBe(38000);
      const jan = resolveMonthlyPlan(
        (await l.getLedgerSnapshot()).plans!,
        "2027-01",
      );
      expect(jan.budget.lines.find((x) => x.id === groceries.id)?.name).toBe(
        "Groceries",
      );
      pair.budget.lines = pair.budget.lines.filter(
        (x) => x.id !== groceries.id,
      );
      expect(
        calculateFinancialForecast(
          pair,
          (await l.getLedgerSnapshot()).rows,
        ).lines.find((x) => !x.planned)?.spent,
      ).toBe(38000);
    }),
  30000,
);
test(
  "upgrade resolves only unambiguous names and preserves old owner decisions",
  () =>
    isolated(async (admin, connect) => {
      await migrate(admin, 7);
      await admin.query("insert into ledger.owners(owner) values($1)", [
        principal,
      ]);
      const home = id(),
        key = id();
      for (const i of [1, 2]) {
        const lines = [
          { id: home, name: i === 1 ? "Home" : "Housing", cents: 100 },
          { id: id(), name: "Food", cents: 100 },
        ];
        await admin.query(
          "insert into ledger.plans values($1,$2,$3,'legacy',$4)",
          [
            principal,
            i,
            i === 1 ? key : id(),
            {
              rev: i,
              profiles: [],
              defaults: [],
              months: { [month]: { budget: { lines }, income: { lines: [] } } },
            },
          ],
        );
      }
      for (const name of ["Home", "Food"])
        await admin.query(
          "insert into ledger.events(owner,id,effective,merchant,category,cents,rev) values($1,$2,'2026-12-01','A',$3,100,1)",
          [principal, id(), name],
        );
      await migrate(admin);
      await migrate(admin);
      await admin.query("reset role");
      const l = new LedgerService(connect(), principal),
        v = await l.getLedgerSnapshot();
      await expect(l.confirmOrCancelOperation(key)).rejects.toThrow("conflict");
      expect(v.rows.find((x) => x.category === "Home")?.categoryId).toBe(home);
      expect(v.rows.find((x) => x.category === "Food")?.categoryId).toBeNull();
    }, false),
  30000,
);

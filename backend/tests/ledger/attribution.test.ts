import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { seedFinancialWorkspace } from "../support/financial-workspace.seed.js";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
} from "../../../shared/contracts/financial-planning.js";
import { migrate } from "../../src/infrastructure/database/schema.migrations.js";
const month = "2026-12";
test(
  "renames and reusing a label preserve refund and purchase identity through edit and undo",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(ledger);
      const snapshot = await ledger.getLedgerSnapshot(),
        pair = resolveMonthlyPlan(snapshot.plans!, month);
      const groceries = pair.budget.lines.find((x) => x.name === "Groceries")!;
      groceries.name = "Market";
      pair.budget.lines.push({ id: id(), name: "Groceries", cents: 0 });
      expect(
        calculateFinancialForecast(pair, snapshot.rows).lines.find(
          (x) => x.name === "Market",
        )?.spent,
      ).toBe(38000);
      await ledger.applyFinancialPlanChange({
        key: id(),
        action: "apply",
        month,
        rev: snapshot.plans!.rev,
        basis: { l: snapshot.l, r: snapshot.r },
        next: pair,
      });
      const total = async () =>
        calculateFinancialForecast(
          pair,
          (await ledger.getLedgerSnapshot()).rows,
        ).lines.find((x) => x.name === "Market")?.spent;
      expect(await total()).toBe(38000);
      const old = snapshot.rows.find((x) => x.kind === "refund")!;
      const t = await ledger.submitTransactionCommand({
        key: id(),
        id: old.id,
        action: "edit",
        rev: 1,
        category: "Groceries",
        planMonth: month,
        planRev: snapshot.plans!.rev + 1,
        categoryId: pair.budget.lines.at(-1)!.id,
      });
      expect(await total()).toBe(42000);
      await ledger.submitTransactionCommand({
        key: id(),
        id: old.id,
        action: "undo",
        operation: t.key,
        reason: "Test",
        rev: 2,
      });
      expect(await total()).toBe(38000);
      const jan = resolveMonthlyPlan(
        (await ledger.getLedgerSnapshot()).plans!,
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
          (await ledger.getLedgerSnapshot()).rows,
        ).lines.find((x) => !x.planned)?.spent,
      ).toBe(38000);
    }),
  30000,
);
test(
  "upgrade resolves only unambiguous names and preserves old owner decisions",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await migrate(admin, 7);
      await admin.query("insert into ledger.owners(owner) values($1)", [
        ownerId,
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
            ownerId,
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
          [ownerId, id(), name],
        );
      await migrate(admin);
      await migrate(admin);
      await admin.query("reset role");
      const ledger = new LedgerService(connect(), ownerId),
        snapshot = await ledger.getLedgerSnapshot();
      await expect(ledger.confirmOrCancelOperation(key)).rejects.toThrow(
        "conflict",
      );
      expect(snapshot.rows.find((x) => x.category === "Home")?.categoryId).toBe(
        home,
      );
      expect(
        snapshot.rows.find((x) => x.category === "Food")?.categoryId,
      ).toBeNull();
    }, false),
  30000,
);

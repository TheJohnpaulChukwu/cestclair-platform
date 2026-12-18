import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import {
  withIsolatedLedger,
  ownerId,
  latch,
} from "../support/ledger-test-environment.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
} from "../../../shared/contracts/financial-planning.js";
import type { LedgerSnapshot } from "../../../shared/contracts/manual-transactions.js";
import { seedFinancialWorkspace } from "../support/financial-workspace.seed.js";
const december = "2026-12",
  january = "2027-01";
function buildPurchaseCommand(
  snapshot: LedgerSnapshot,
  month = january,
  category = "Dining",
) {
  return {
    action: "add",
    key: id(),
    date: month + "-17",
    category,
    currency: "CAD",
    merchant: "Tickets",
    cents: 10000,
    planRev: snapshot.plans!.rev,
    planMonth: month,
    categoryId:
      resolveMonthlyPlan(snapshot.plans!, month).budget.lines.find(
        (budgetLine) => budgetLine.name === category,
      )?.id ?? null,
  };
}
test.each(["purchase", "refund", "edit"])(
  "reviewed category for %s survives rename and reuse",
  (kind) =>
    withIsolatedLedger(async (admin, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId),
        secondLedger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(primaryLedger);
      const snapshot = await primaryLedger.getLedgerSnapshot(),
        monthlyPlan = resolveMonthlyPlan(snapshot.plans!, december),
        original = monthlyPlan.budget.lines[1]!,
        replacement = { name: "Groceries", id: id(), cents: 0 };
      const old = buildPurchaseCommand(snapshot, december, "Groceries"),
        row = snapshot.rows.find((r) => r.merchant === "Juniper Table")!;
      const command =
        kind === "edit"
          ? {
              action: "edit",
              key: id(),
              id: row.id,
              rev: row.rev,
              category: old.category,
              categoryId: original.id,
              planRev: old.planRev,
              planMonth: december,
            }
          : { ...old, kind };
      original.name = "Market";
      monthlyPlan.budget.lines.push(replacement);
      await secondLedger.applyFinancialPlanChange({
        action: "apply",
        month: december,
        key: id(),
        rev: old.planRev,
        basis: { l: snapshot.l, r: snapshot.r },
        next: monthlyPlan,
      });
      const changed = await secondLedger.getLedgerSnapshot(),
        rev = changed.plans!.rev;
      const fresh = { ...command, planRev: rev };
      async function durable() {
        const data = [];
        for (const table of [
          "events",
          "audit",
          "plans",
          "owners",
          "operations",
          "receipts",
          "cancelled",
        ])
          data.push(
            (
              await admin.query(
                "select to_jsonb(t) from ledger." + table + " t order by 1",
              )
            ).rows,
          );
        return data;
      }
      const before = await durable();
      for (const bad of [
        {
          ...command,
          planMonth: undefined,
          planRev: undefined,
          categoryId: undefined,
        },
        command,
        fresh,
        { ...fresh, categoryId: replacement.id, planMonth: january },
        { ...fresh, categoryId: replacement.id, planRev: undefined },
        { ...fresh, categoryId: undefined },
        { ...fresh, categoryId: null },
        { ...fresh, categoryId: id() },
      ])
        await expect(
          primaryLedger.submitTransactionCommand(bad),
        ).rejects.toThrow();
      expect(await durable()).toEqual(before);
      const approved = { ...fresh, category: "Market" };
      const receipt = await primaryLedger.submitTransactionCommand(approved);
      expect(await secondLedger.submitTransactionCommand(approved)).toEqual(
        receipt,
      );
      await expect(
        primaryLedger.submitTransactionCommand({
          ...approved,
          categoryId: replacement.id,
        }),
      ).rejects.toThrow("conflict");
      const saved = await primaryLedger.getLedgerSnapshot();
      expect(saved.rows.find((r) => r.id === receipt.id)?.categoryId).toBe(
        original.id,
      );
      expect(
        calculateFinancialForecast(monthlyPlan, saved.rows).projected,
      ).toBe(120000);
      if (kind === "purchase")
        expect(
          calculateFinancialForecast(monthlyPlan, saved.rows).lines.find(
            (line) => line.key === original.id,
          )?.spent,
        ).toBe(48000);
      const move = {
        action: "edit",
        key: id(),
        id: receipt.id,
        rev: receipt.rev,
        planRev: rev,
        planMonth: december,
        category: "Groceries",
        categoryId: replacement.id,
      };
      const changedRow = await secondLedger.submitTransactionCommand(move);
      if (kind === "purchase")
        expect(
          calculateFinancialForecast(
            monthlyPlan,
            (await primaryLedger.getLedgerSnapshot()).rows,
          ),
        ).toMatchObject({
          spent: 246000,
          projected: 110000,
        });
      await primaryLedger.submitTransactionCommand({
        action: "undo",
        key: id(),
        id: receipt.id,
        operation: changedRow.key,
        rev: changedRow.rev,
        reason: "restore",
      });
      expect(
        (await secondLedger.getLedgerSnapshot()).rows.find(
          (r) => r.id === receipt.id,
        )?.categoryId,
      ).toBe(original.id);
    }),
  30000,
);

test.each(["budget", "income", "replacement"])(
  "first posting pins the month before later %s changes",
  (variant) =>
    withIsolatedLedger(async (_, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(primaryLedger);
      const snapshot = await primaryLedger.getLedgerSnapshot(),
        purchaseCommand = buildPurchaseCommand(snapshot),
        expected = resolveMonthlyPlan(snapshot.plans!, january);
      const receipt =
        await primaryLedger.submitTransactionCommand(purchaseCommand);
      const saved = await primaryLedger.getLedgerSnapshot();
      expect(saved.plans!.months[january]).toEqual(expected);
      const profile = structuredClone(
        variant === "income" ? expected.income : expected.budget,
      );
      if (variant === "replacement") {
        profile.id = id();
        profile.name = "New";
        profile.lines[2]!.id = id();
      } else
        profile.lines[variant === "income" ? 0 : 2]!.cents +=
          variant === "income" ? 100000 : 50000;
      let rev = saved.plans!.rev;
      await primaryLedger.applyFinancialPlanChange({
        action: "save",
        key: id(),
        month: december,
        profile,
        rev: rev++,
      });
      if (variant === "replacement")
        await primaryLedger.applyFinancialPlanChange({
          action: "default",
          key: id(),
          month: december,
          id: profile.id,
          rev,
        });
      const secondLedger = new LedgerService(connect(), ownerId);
      expect(
        await secondLedger.submitTransactionCommand(purchaseCommand),
      ).toEqual(receipt);
      const after = await secondLedger.getLedgerSnapshot();
      expect(after.plans!.months[january]).toEqual(expected);
      expect(after.plans!.months[december]).toEqual(
        snapshot.plans!.months[december],
      );
      expect(
        calculateFinancialForecast(
          resolveMonthlyPlan(after.plans!, january),
          after.rows.filter((r) => r.date.startsWith(january)),
        ),
      ).toMatchObject({ spent: 10000, projected: 120000, recorded: -10000 });
    }),
  30000,
);
test.each(["open", "save", "default"])(
  "serialize first posting against %s in either order",
  async (action) => {
    for (const postFirst of [true, false])
      await withIsolatedLedger(async (_, connect) => {
        const primaryLedger = new LedgerService(connect(), ownerId);
        await seedFinancialWorkspace(primaryLedger);
        const initial = await primaryLedger.getLedgerSnapshot();
        const profile = structuredClone(
          resolveMonthlyPlan(initial.plans!, january).budget,
        );
        profile.lines[2]!.cents = 85000;
        if (action === "default") {
          profile.id = id();
          profile.name = "Alternate";
          profile.lines[2]!.id = id();
          await primaryLedger.applyFinancialPlanChange({
            action: "save",
            month: december,
            key: id(),
            rev: initial.plans!.rev,
            profile,
          });
        }
        const snapshot = await primaryLedger.getLedgerSnapshot(),
          purchaseCommand = buildPurchaseCommand(snapshot);
        const plan = {
          action,
          month: january,
          key: id(),
          rev: snapshot.plans!.rev,
          ...(action === "save"
            ? { profile }
            : action === "default"
              ? { id: profile.id }
              : {}),
        };
        const entered = latch(),
          release = latch();
        const secondLedger = new LedgerService(connect(), ownerId, {
          beforeCommit: async () => {
            entered.resolve();
            await release.promise;
          },
        });
        const winner = postFirst
          ? secondLedger.submitTransactionCommand(purchaseCommand)
          : secondLedger.applyFinancialPlanChange(plan);
        await Promise.race([entered.promise, winner]);
        const second = postFirst
          ? primaryLedger.applyFinancialPlanChange(plan)
          : primaryLedger.submitTransactionCommand(purchaseCommand);
        release.resolve();
        const outcomes = await Promise.allSettled([winner, second]);
        expect(outcomes.map((r) => r.status)).toEqual([
          "fulfilled",
          "rejected",
        ]);
        const fresh = await primaryLedger.getLedgerSnapshot();
        expect(fresh.l).toBe(snapshot.l + Number(postFirst));
        expect(fresh.plans!.rev).toBe(snapshot.plans!.rev + 1);
        if (!postFirst)
          await primaryLedger.submitTransactionCommand(
            buildPurchaseCommand(fresh),
          );
        const final = await primaryLedger.getLedgerSnapshot();
        expect(final.plans!.months[january]!.budget.lines[2]!.cents).toBe(
          !postFirst && action !== "open" ? 85000 : 35000,
        );
        expect(
          final.rows.find((r) => r.date.startsWith(january))?.categoryId,
        ).toBe(final.plans!.months[january]!.budget.lines[2]!.id);
        expect(
          final.rows.filter((r) => r.date.startsWith(january)),
        ).toHaveLength(1);
      });
  },
  30000,
);
test(
  "first-use snapshot and receipt survive or roll back together",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(primaryLedger);
      const snapshot = await primaryLedger.getLedgerSnapshot(),
        purchaseCommand = buildPurchaseCommand(snapshot);
      async function fail() {
        throw Error("interrupted");
      }
      await expect(
        new LedgerService(connect(), ownerId, {
          beforeCommit: fail,
        }).submitTransactionCommand(purchaseCommand),
      ).rejects.toThrow("rolled-back");
      expect(await primaryLedger.getLedgerSnapshot()).toEqual(snapshot);
      await expect(
        new LedgerService(connect(), ownerId, {
          afterCommit: fail,
        }).submitTransactionCommand(purchaseCommand),
      ).rejects.toThrow();
      const committed = await primaryLedger.getLedgerSnapshot();
      expect(committed.plans!.months[january]).toEqual(
        resolveMonthlyPlan(snapshot.plans!, january),
      );
      expect(
        await primaryLedger.confirmOrCancelOperation(purchaseCommand.key),
      ).toEqual({
        committed: true,
      });
      expect(
        await primaryLedger.submitTransactionCommand(purchaseCommand),
      ).toEqual(await primaryLedger.getOperationReceipt(purchaseCommand.key));
      expect(await primaryLedger.getLedgerSnapshot()).toEqual(committed);
    }),
  30000,
);

test.each(["income", "budget"])(
  "partial %s defaults freeze without borrowing future plans",
  (kind) =>
    withIsolatedLedger(async (_, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId);
      const profile = {
        id: id(),
        kind,
        name: "Only",
        lines: [{ id: id(), name: "Dining", cents: 35000 }],
      };
      await primaryLedger.applyFinancialPlanChange({
        action: "save",
        profile,
        key: id(),
        rev: 0,
        month: december,
      });
      const original = await primaryLedger.getLedgerSnapshot();
      const earlier = buildPurchaseCommand(original, "2026-11");
      await primaryLedger.submitTransactionCommand(earlier);
      const first = buildPurchaseCommand(original);
      await primaryLedger.submitTransactionCommand(first);
      const saved = await primaryLedger.getLedgerSnapshot();
      expect(saved.plans!.months["2026-11"]).toBeUndefined();
      expect(
        saved.rows.find((r) => r.date === earlier.date)?.categoryId,
      ).toBeNull();
      const monthlyPlan = saved.plans!.months[january]!;
      expect(monthlyPlan).toEqual(resolveMonthlyPlan(original.plans!, january));
      expect(
        monthlyPlan[kind === "income" ? "budget" : "income"].lines,
      ).toHaveLength(0);
      await expect(
        primaryLedger.applyFinancialPlanChange({
          action: "open",
          month: january,
          rev: saved.plans!.rev,
          key: first.key,
        }),
      ).rejects.toThrow("conflict");
      const other = {
        ...profile,
        id: id(),
        kind: kind === "income" ? "budget" : "income",
      };
      await primaryLedger.applyFinancialPlanChange({
        action: "save",
        profile: other,
        key: id(),
        rev: saved.plans!.rev,
        month: december,
      });
      expect(
        (await primaryLedger.getLedgerSnapshot()).plans!.months[january],
      ).toEqual(monthlyPlan);
      expect(
        await primaryLedger.submitTransactionCommand(earlier),
      ).toMatchObject({ l: 1 });
    }),
  30000,
);

test(
  "concurrent exact first-use delivery commits one snapshot and one operation",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId),
        secondLedger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(primaryLedger);
      const snapshot = await primaryLedger.getLedgerSnapshot(),
        purchaseCommand = buildPurchaseCommand(snapshot);
      const [firstReceipt, secondReceipt] = await Promise.all([
        primaryLedger.submitTransactionCommand(purchaseCommand),
        secondLedger.submitTransactionCommand(purchaseCommand),
      ]);
      expect(firstReceipt).toEqual(secondReceipt);
      expect(firstReceipt).toMatchObject({
        l: snapshot.l + 1,
        r: snapshot.r + 1,
      });
      for (const table of ["audit", "operations", "plans", "receipts"])
        expect(
          (
            await admin.query(
              "select * from ledger." + table + " where operation=$1",
              [purchaseCommand.key],
            )
          ).rowCount,
        ).toBe(1);
      const next = await secondLedger.getLedgerSnapshot();
      expect(next.plans!.rev).toBe(snapshot.plans!.rev + 1);
      expect(next.plans!.months[january]).toEqual(
        resolveMonthlyPlan(snapshot.plans!, january),
      );
      expect(next.rows.filter((r) => r.id === firstReceipt.id)).toHaveLength(1);
    }),
  30000,
);

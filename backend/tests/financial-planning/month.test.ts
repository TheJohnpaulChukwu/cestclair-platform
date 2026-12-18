import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { isolated, principal, latch } from "../support/manual-fixture.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  resolveMonthlyPlan,
  calculateFinancialForecast,
} from "../../../shared/contracts/financial-planning.js";
import type { LedgerSnapshot } from "../../../shared/contracts/manual-transactions.js";
import { seed } from "../support/seed.js";
const dec = "2026-12",
  jan = "2027-01";
function entry(v: LedgerSnapshot, month = jan, category = "Dining") {
  return {
    action: "add",
    key: id(),
    date: month + "-17",
    category,
    currency: "CAD",
    merchant: "Tickets",
    cents: 10000,
    planRev: v.plans!.rev,
    planMonth: month,
    categoryId:
      resolveMonthlyPlan(v.plans!, month).budget.lines.find(
        (l) => l.name === category,
      )?.id ?? null,
  };
}
test.each(["purchase", "refund", "edit"])(
  "reviewed category for %s survives rename and reuse",
  (kind) =>
    isolated(async (admin, connect) => {
      const a = new LedgerService(connect(), principal),
        b = new LedgerService(connect(), principal);
      await seed(a);
      const v = await a.getLedgerSnapshot(),
        pair = resolveMonthlyPlan(v.plans!, dec),
        original = pair.budget.lines[1]!,
        replacement = { name: "Groceries", id: id(), cents: 0 };
      const old = entry(v, dec, "Groceries"),
        row = v.rows.find((r) => r.merchant === "Juniper Table")!;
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
              planMonth: dec,
            }
          : { ...old, kind };
      original.name = "Market";
      pair.budget.lines.push(replacement);
      await b.applyFinancialPlanChange({
        action: "apply",
        month: dec,
        key: id(),
        rev: old.planRev,
        basis: { l: v.l, r: v.r },
        next: pair,
      });
      const changed = await b.getLedgerSnapshot(),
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
        { ...fresh, categoryId: replacement.id, planMonth: jan },
        { ...fresh, categoryId: replacement.id, planRev: undefined },
        { ...fresh, categoryId: undefined },
        { ...fresh, categoryId: null },
        { ...fresh, categoryId: id() },
      ])
        await expect(a.submitTransactionCommand(bad)).rejects.toThrow();
      expect(await durable()).toEqual(before);
      const approved = { ...fresh, category: "Market" };
      const receipt = await a.submitTransactionCommand(approved);
      expect(await b.submitTransactionCommand(approved)).toEqual(receipt);
      await expect(
        a.submitTransactionCommand({ ...approved, categoryId: replacement.id }),
      ).rejects.toThrow("conflict");
      const saved = await a.getLedgerSnapshot();
      expect(saved.rows.find((r) => r.id === receipt.id)?.categoryId).toBe(
        original.id,
      );
      expect(calculateFinancialForecast(pair, saved.rows).projected).toBe(
        120000,
      );
      if (kind === "purchase")
        expect(
          calculateFinancialForecast(pair, saved.rows).lines.find(
            (line) => line.key === original.id,
          )?.spent,
        ).toBe(48000);
      const move = {
        action: "edit",
        key: id(),
        id: receipt.id,
        rev: receipt.rev,
        planRev: rev,
        planMonth: dec,
        category: "Groceries",
        categoryId: replacement.id,
      };
      const changedRow = await b.submitTransactionCommand(move);
      if (kind === "purchase")
        expect(
          calculateFinancialForecast(pair, (await a.getLedgerSnapshot()).rows),
        ).toMatchObject({
          spent: 246000,
          projected: 110000,
        });
      await a.submitTransactionCommand({
        action: "undo",
        key: id(),
        id: receipt.id,
        operation: changedRow.key,
        rev: changedRow.rev,
        reason: "restore",
      });
      expect(
        (await b.getLedgerSnapshot()).rows.find((r) => r.id === receipt.id)
          ?.categoryId,
      ).toBe(original.id);
    }),
  30000,
);

test.each(["budget", "income", "replacement"])(
  "first posting pins the month before later %s changes",
  (variant) =>
    isolated(async (_, connect) => {
      const a = new LedgerService(connect(), principal);
      await seed(a);
      const v = await a.getLedgerSnapshot(),
        cmd = entry(v),
        expected = resolveMonthlyPlan(v.plans!, jan);
      const receipt = await a.submitTransactionCommand(cmd);
      const saved = await a.getLedgerSnapshot();
      expect(saved.plans!.months[jan]).toEqual(expected);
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
      await a.applyFinancialPlanChange({
        action: "save",
        key: id(),
        month: dec,
        profile,
        rev: rev++,
      });
      if (variant === "replacement")
        await a.applyFinancialPlanChange({
          action: "default",
          key: id(),
          month: dec,
          id: profile.id,
          rev,
        });
      const b = new LedgerService(connect(), principal);
      expect(await b.submitTransactionCommand(cmd)).toEqual(receipt);
      const after = await b.getLedgerSnapshot();
      expect(after.plans!.months[jan]).toEqual(expected);
      expect(after.plans!.months[dec]).toEqual(v.plans!.months[dec]);
      expect(
        calculateFinancialForecast(
          resolveMonthlyPlan(after.plans!, jan),
          after.rows.filter((r) => r.date.startsWith(jan)),
        ),
      ).toMatchObject({ spent: 10000, projected: 120000, recorded: -10000 });
    }),
  30000,
);
test.each(["open", "save", "default"])(
  "serialize first posting against %s in either order",
  async (action) => {
    for (const postFirst of [true, false])
      await isolated(async (_, connect) => {
        const a = new LedgerService(connect(), principal);
        await seed(a);
        const initial = await a.getLedgerSnapshot();
        const profile = structuredClone(
          resolveMonthlyPlan(initial.plans!, jan).budget,
        );
        profile.lines[2]!.cents = 85000;
        if (action === "default") {
          profile.id = id();
          profile.name = "Alternate";
          profile.lines[2]!.id = id();
          await a.applyFinancialPlanChange({
            action: "save",
            month: dec,
            key: id(),
            rev: initial.plans!.rev,
            profile,
          });
        }
        const v = await a.getLedgerSnapshot(),
          cmd = entry(v);
        const plan = {
          action,
          month: jan,
          key: id(),
          rev: v.plans!.rev,
          ...(action === "save"
            ? { profile }
            : action === "default"
              ? { id: profile.id }
              : {}),
        };
        const entered = latch(),
          release = latch();
        const b = new LedgerService(connect(), principal, {
          beforeCommit: async () => {
            entered.resolve();
            await release.promise;
          },
        });
        const winner = postFirst
          ? b.submitTransactionCommand(cmd)
          : b.applyFinancialPlanChange(plan);
        await Promise.race([entered.promise, winner]);
        const second = postFirst
          ? a.applyFinancialPlanChange(plan)
          : a.submitTransactionCommand(cmd);
        release.resolve();
        const outcomes = await Promise.allSettled([winner, second]);
        expect(outcomes.map((r) => r.status)).toEqual([
          "fulfilled",
          "rejected",
        ]);
        const fresh = await a.getLedgerSnapshot();
        expect(fresh.l).toBe(v.l + Number(postFirst));
        expect(fresh.plans!.rev).toBe(v.plans!.rev + 1);
        if (!postFirst) await a.submitTransactionCommand(entry(fresh));
        const final = await a.getLedgerSnapshot();
        expect(final.plans!.months[jan]!.budget.lines[2]!.cents).toBe(
          !postFirst && action !== "open" ? 85000 : 35000,
        );
        expect(final.rows.find((r) => r.date.startsWith(jan))?.categoryId).toBe(
          final.plans!.months[jan]!.budget.lines[2]!.id,
        );
        expect(final.rows.filter((r) => r.date.startsWith(jan))).toHaveLength(
          1,
        );
      });
  },
  30000,
);
test(
  "first-use snapshot and receipt survive or roll back together",
  () =>
    isolated(async (_, connect) => {
      const a = new LedgerService(connect(), principal);
      await seed(a);
      const v = await a.getLedgerSnapshot(),
        cmd = entry(v);
      async function fail() {
        throw Error("interrupted");
      }
      await expect(
        new LedgerService(connect(), principal, {
          beforeCommit: fail,
        }).submitTransactionCommand(cmd),
      ).rejects.toThrow("rolled-back");
      expect(await a.getLedgerSnapshot()).toEqual(v);
      await expect(
        new LedgerService(connect(), principal, {
          afterCommit: fail,
        }).submitTransactionCommand(cmd),
      ).rejects.toThrow();
      const committed = await a.getLedgerSnapshot();
      expect(committed.plans!.months[jan]).toEqual(
        resolveMonthlyPlan(v.plans!, jan),
      );
      expect(await a.confirmOrCancelOperation(cmd.key)).toEqual({
        committed: true,
      });
      expect(await a.submitTransactionCommand(cmd)).toEqual(
        await a.getOperationReceipt(cmd.key),
      );
      expect(await a.getLedgerSnapshot()).toEqual(committed);
    }),
  30000,
);

test.each(["income", "budget"])(
  "partial %s defaults freeze without borrowing future plans",
  (kind) =>
    isolated(async (_, connect) => {
      const a = new LedgerService(connect(), principal);
      const profile = {
        id: id(),
        kind,
        name: "Only",
        lines: [{ id: id(), name: "Dining", cents: 35000 }],
      };
      await a.applyFinancialPlanChange({
        action: "save",
        profile,
        key: id(),
        rev: 0,
        month: dec,
      });
      const original = await a.getLedgerSnapshot();
      const earlier = entry(original, "2026-11");
      await a.submitTransactionCommand(earlier);
      const first = entry(original);
      await a.submitTransactionCommand(first);
      const saved = await a.getLedgerSnapshot();
      expect(saved.plans!.months["2026-11"]).toBeUndefined();
      expect(
        saved.rows.find((r) => r.date === earlier.date)?.categoryId,
      ).toBeNull();
      const pair = saved.plans!.months[jan]!;
      expect(pair).toEqual(resolveMonthlyPlan(original.plans!, jan));
      expect(pair[kind === "income" ? "budget" : "income"].lines).toHaveLength(
        0,
      );
      await expect(
        a.applyFinancialPlanChange({
          action: "open",
          month: jan,
          rev: saved.plans!.rev,
          key: first.key,
        }),
      ).rejects.toThrow("conflict");
      const other = {
        ...profile,
        id: id(),
        kind: kind === "income" ? "budget" : "income",
      };
      await a.applyFinancialPlanChange({
        action: "save",
        profile: other,
        key: id(),
        rev: saved.plans!.rev,
        month: dec,
      });
      expect((await a.getLedgerSnapshot()).plans!.months[jan]).toEqual(pair);
      expect(await a.submitTransactionCommand(earlier)).toMatchObject({ l: 1 });
    }),
  30000,
);

test(
  "concurrent exact first-use delivery commits one snapshot and one operation",
  () =>
    isolated(async (admin, connect) => {
      const a = new LedgerService(connect(), principal),
        b = new LedgerService(connect(), principal);
      await seed(a);
      const v = await a.getLedgerSnapshot(),
        cmd = entry(v);
      const [x, y] = await Promise.all([
        a.submitTransactionCommand(cmd),
        b.submitTransactionCommand(cmd),
      ]);
      expect(x).toEqual(y);
      expect(x).toMatchObject({ l: v.l + 1, r: v.r + 1 });
      for (const table of ["audit", "operations", "plans", "receipts"])
        expect(
          (
            await admin.query(
              "select * from ledger." + table + " where operation=$1",
              [cmd.key],
            )
          ).rowCount,
        ).toBe(1);
      const next = await b.getLedgerSnapshot();
      expect(next.plans!.rev).toBe(v.plans!.rev + 1);
      expect(next.plans!.months[jan]).toEqual(
        resolveMonthlyPlan(v.plans!, jan),
      );
      expect(next.rows.filter((r) => r.id === x.id)).toHaveLength(1);
    }),
  30000,
);

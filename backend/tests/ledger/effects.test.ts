import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { isolated, principal } from "../support/manual-fixture.js";
test(
  "spending, debt, income and goal funding stay independent",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);
      const add = (kind: string, cents: number, account: string, extra = {}) =>
        l.submitTransactionCommand({
          action: "add",
          key: randomUUID(),
          currency: "CAD",
          date: "2026-12-31",
          merchant: "Example",
          category: "Dining",
          kind,
          account,
          cents,
          ...extra,
        });
      const purchase = await add("purchase", 10000, "card");
      await add("refund", 1500, "card", {
        related: purchase.id,
        relatedRev: purchase.rev,
      });
      await add("repayment", 5000, "chequing", { payment: "independent" });
      await add("contribution", 20000, "chequing");
      await add("transfer", 3000, "savings");
      expect(await l.getLedgerSnapshot()).toMatchObject({
        total: 8500,
        debtChange: 3500,
        savings: 20000,
      });
      await add("withdrawal", 3000, "savings");
      await add("income", 500000, "chequing");
      await add("purchase", 1200, "unknown");
      expect(await l.getLedgerSnapshot()).toMatchObject({
        total: 9700,
        debtChange: 3500,
        savings: 17000,
        income: 500000,
      });
      await expect(
        add("income", 200, "card", { pending: true }),
      ).rejects.toThrow();
      await expect(
        add("refund", 100, "card", { related: randomUUID(), relatedRev: 1 }),
      ).rejects.toThrow();
      const p = await add("purchase", 8000, "card", { pending: true });
      const edit = await l.submitTransactionCommand({
        action: "edit",
        reason: "Statement",
        id: p.id,
        key: randomUUID(),
        rev: 1,
        cents: 8200,
        posted: "2027-01-02",
      });
      expect(
        (await l.getLedgerSnapshot()).rows.find((r) => r.id === p.id),
      ).toMatchObject({
        date: "2026-12-31",
        posted: "2027-01-02",
        pending: false,
        cents: 8200,
      });
      await l.submitTransactionCommand({
        action: "undo",
        id: p.id,
        key: randomUUID(),
        rev: 2,
        operation: edit.key,
        reason: "Wrong match",
      });
      expect(
        (await l.getLedgerSnapshot()).rows.find((r) => r.id === p.id),
      ).toMatchObject({
        pending: true,
        cents: 8000,
        posted: null,
      });
    }),
  30000,
);
test(
  "a confirmed second leg cannot repay the debt twice or invent utilization",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);
      const payment = (account: string, related?: string, cents = 5000) =>
        l.submitTransactionCommand({
          action: "add",
          key: randomUUID(),
          currency: "CAD",
          date: "2026-12-02",
          merchant: "Card",
          category: "Payment",
          account,
          kind: "repayment",
          cents,
          related,
          ...(related
            ? { payment: "counterpart", relatedRev: 1 }
            : { payment: "independent" }),
        });
      const t = await payment("chequing");
      await expect(payment("chequing", t.id)).rejects.toThrow();
      await expect(payment("card", t.id, 5001)).rejects.toThrow();
      await payment("card", t.id);
      await expect(payment("card", t.id)).rejects.toThrow();
      await expect(
        l.submitTransactionCommand({
          action: "edit",
          key: randomUUID(),
          id: t.id,
          rev: 1,
          cents: 4000,
          reason: "Change",
        }),
      ).rejects.toThrow();
      const v = await l.getLedgerSnapshot();
      expect(v.debtChange).toBe(-5000);
      expect(v.total).toBe(0);
      expect(v).not.toHaveProperty("utilization");
    }),
  30000,
);
test.each(["card", "chequing"])(
  "protect both amounts with %s first",
  (first) =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);
      const add = (account: string, related?: string) =>
        l.submitTransactionCommand({
          key: randomUUID(),
          kind: "repayment",
          merchant: "Example",
          category: "Cards",
          cents: 20000,
          date: "2026-12-10",
          action: "add",
          account,
          related,
          ...(related
            ? { payment: "counterpart", relatedRev: 1 }
            : { payment: "independent" }),
          currency: "CAD",
        });
      const a = await add(first),
        b = await add(first === "card" ? "chequing" : "card", a.id);
      for (const t of [a, b])
        await expect(
          l.submitTransactionCommand({
            key: randomUUID(),
            action: "edit",
            id: t.id,
            rev: t.rev,
            reason: "Wrong amount",
            cents: 19900,
          }),
        ).rejects.toThrow("paired");
      const v = await l.getLedgerSnapshot();
      expect(v.debtChange).toBe(-20000);
      expect(v.rows.map((x) => [x.cents, x.rev, x.history.length])).toEqual([
        [20000, 1, 1],
        [20000, 1, 1],
      ]);
    }),
  30000,
);

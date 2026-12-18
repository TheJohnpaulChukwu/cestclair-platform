import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { isolated, principal, other } from "../support/manual-fixture.js";
const purchase = (key: string) => ({
  key,
  action: "add",
  merchant: "Test",
  category: "Home",
  currency: "CAD",
  date: "2026-12-10",
  cents: 123,
});
const plan = (key: string) => ({
  key,
  action: "open",
  month: "2026-12",
  rev: 0,
});
test.each(["ledger", "plan", "cancelled", "race"])(
  "one decision per owner across routes, %s first",
  (order) =>
    isolated(async (_, connect) => {
      const a = new LedgerService(connect(), principal),
        b = new LedgerService(connect(), principal),
        key = id();
      const save = () => a.submitTransactionCommand(purchase(key)),
        open = () => b.applyFinancialPlanChange(plan(key));
      if (order === "race") {
        const results = await Promise.allSettled([open(), save()]);
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      } else if (order === "ledger") {
        const receipt = await save();
        await expect(open()).rejects.toThrow("conflict");
        expect(await save()).toEqual(receipt);
      } else if (order === "plan") {
        const receipt = await open();
        await expect(save()).rejects.toThrow("conflict");
        await expect(a.confirmOrCancelOperation(key)).rejects.toThrow(
          "conflict",
        );
        expect(await open()).toEqual(receipt);
        const second = id(),
          again = { ...plan(second), rev: 1 };
        expect(await b.applyFinancialPlanChange(again)).toEqual({ rev: 1 });
        await expect(
          a.submitTransactionCommand(purchase(second)),
        ).rejects.toThrow("conflict");
        await b.applyFinancialPlanChange({
          ...plan(id()),
          month: "2027-01",
          rev: 1,
        });
        expect(await b.applyFinancialPlanChange(again)).toEqual({ rev: 1 });
      } else {
        await a.confirmOrCancelOperation(key);
        await expect(open()).rejects.toThrow("conflict");
        await expect(save()).rejects.toThrow("conflict");
      }
      const view = await b.getLedgerSnapshot();
      expect(view.rows.length + Object.keys(view.plans!.months).length).toBe(
        order === "cancelled" ? 0 : order === "plan" ? 2 : 1,
      );
      await new LedgerService(connect(other), other).submitTransactionCommand(
        purchase(key),
      );
    }),
  30000,
);
test(
  "a failed transaction claim rolls back and leaves no phantom cancellation",
  () =>
    isolated(async (_, connect) => {
      const pool = connect(),
        l = new LedgerService(pool, principal),
        key = id();
      const failing = new LedgerService(pool, principal, {
        beforeCommit: async () => {
          throw Error("fixture");
        },
      });
      await expect(
        failing.submitTransactionCommand(purchase(key)),
      ).rejects.toThrow();
      await expect(l.applyFinancialPlanChange(plan(key))).resolves.toEqual({
        rev: 1,
      });
      expect(await l.getOperationReceipt(key)).toBeNull();
      expect((await l.getLedgerSnapshot()).rows).toEqual([]);
    }),
  30000,
);

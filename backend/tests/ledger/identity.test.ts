import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";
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
    withIsolatedLedger(async (_, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId),
        secondLedger = new LedgerService(connect(), ownerId),
        key = id();
      const save = () => primaryLedger.submitTransactionCommand(purchase(key)),
        open = () => secondLedger.applyFinancialPlanChange(plan(key));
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
        await expect(
          primaryLedger.confirmOrCancelOperation(key),
        ).rejects.toThrow("conflict");
        expect(await open()).toEqual(receipt);
        const second = id(),
          again = { ...plan(second), rev: 1 };
        expect(await secondLedger.applyFinancialPlanChange(again)).toEqual({
          rev: 1,
        });
        await expect(
          primaryLedger.submitTransactionCommand(purchase(second)),
        ).rejects.toThrow("conflict");
        await secondLedger.applyFinancialPlanChange({
          ...plan(id()),
          month: "2027-01",
          rev: 1,
        });
        expect(await secondLedger.applyFinancialPlanChange(again)).toEqual({
          rev: 1,
        });
      } else {
        await primaryLedger.confirmOrCancelOperation(key);
        await expect(open()).rejects.toThrow("conflict");
        await expect(save()).rejects.toThrow("conflict");
      }
      const view = await secondLedger.getLedgerSnapshot();
      expect(view.rows.length + Object.keys(view.plans!.months).length).toBe(
        order === "cancelled" ? 0 : order === "plan" ? 2 : 1,
      );
      await new LedgerService(
        connect(otherOwnerId),
        otherOwnerId,
      ).submitTransactionCommand(purchase(key));
    }),
  30000,
);
test(
  "a failed transaction claim rolls back and leaves no phantom cancellation",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const pool = connect(),
        ledger = new LedgerService(pool, ownerId),
        key = id();
      const failing = new LedgerService(pool, ownerId, {
        beforeCommit: async () => {
          throw Error("fixture");
        },
      });
      await expect(
        failing.submitTransactionCommand(purchase(key)),
      ).rejects.toThrow();
      await expect(ledger.applyFinancialPlanChange(plan(key))).resolves.toEqual(
        {
          rev: 1,
        },
      );
      expect(await ledger.getOperationReceipt(key)).toBeNull();
      expect((await ledger.getLedgerSnapshot()).rows).toEqual([]);
    }),
  30000,
);

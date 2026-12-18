import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { Ledger } from "../../src/ledger/ledger.service.js";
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
      const a = new Ledger(connect(), principal),
        b = new Ledger(connect(), principal),
        key = id();
      const save = () => a.write(purchase(key)),
        open = () => b.plan(plan(key));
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
        await expect(a.resolve(key)).rejects.toThrow("conflict");
        expect(await open()).toEqual(receipt);
        const second = id(),
          again = { ...plan(second), rev: 1 };
        expect(await b.plan(again)).toEqual({ rev: 1 });
        await expect(a.write(purchase(second))).rejects.toThrow("conflict");
        await b.plan({ ...plan(id()), month: "2027-01", rev: 1 });
        expect(await b.plan(again)).toEqual({ rev: 1 });
      } else {
        await a.resolve(key);
        await expect(open()).rejects.toThrow("conflict");
        await expect(save()).rejects.toThrow("conflict");
      }
      const view = await b.read();
      expect(view.rows.length + Object.keys(view.plans!.months).length).toBe(
        order === "cancelled" ? 0 : order === "plan" ? 2 : 1,
      );
      await new Ledger(connect(other), other).write(purchase(key));
    }),
  30000,
);
test(
  "a failed transaction claim rolls back and leaves no phantom cancellation",
  () =>
    isolated(async (_, connect) => {
      const pool = connect(),
        l = new Ledger(pool, principal),
        key = id();
      const failing = new Ledger(pool, principal, {
        beforeCommit: async () => {
          throw Error("fixture");
        },
      });
      await expect(failing.write(purchase(key))).rejects.toThrow();
      await expect(l.plan(plan(key))).resolves.toEqual({ rev: 1 });
      expect(await l.receipt(key)).toBeNull();
      expect((await l.read()).rows).toEqual([]);
    }),
  30000,
);

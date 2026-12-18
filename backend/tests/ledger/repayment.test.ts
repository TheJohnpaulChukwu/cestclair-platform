import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { Ledger } from "../../src/ledger/ledger.service.js";
import { isolated, principal, other } from "../support/manual-fixture.js";
import { seed } from "../support/seed.js";

function payment(account: string) {
  return {
    action: "add",
    currency: "CAD",
    key: id(),
    date: "2026-12-10",
    merchant: "Example",
    kind: "repayment",
    account,
    category: "Cards",
    cents: 20000,
  };
}
test(
  "no implicit payment when the choice or reference is missing",
  () =>
    isolated(async (admin, connect) => {
      const l = new Ledger(connect(), principal);
      const base = payment("card");
      for (const extra of [
        {},
        { payment: "counterpart" },
        { payment: "independent", related: id() },
        { payment: "counterpart", related: id() },
        { payment: "independent", relatedRev: 1 },
        { payment: "independent", kind: "transfer" },
      ]) {
        await expect(l.write({ ...base, ...extra })).rejects.toThrow("invalid");
      }
      expect(
        (await admin.query("select * from ledger.operations")).rowCount,
      ).toBe(0);
      expect((await l.read()).l).toBe(0);
    }),
  30000,
);

test.each(["chequing", "card"])(
  "exactly one matching operation wins with %s first",
  (first) =>
    isolated(async (admin, connect) => {
      const a = new Ledger(connect(), principal),
        b = new Ledger(connect(), principal);
      const root = { ...payment(first), payment: "independent" };
      const source = await a.write(root);
      const mirror = {
        ...payment(first === "card" ? "chequing" : "card"),
        payment: "counterpart",
        related: source.id,
        relatedRev: 1,
      };
      await expect(
        new Ledger(connect(other), other).write(mirror),
      ).rejects.toThrow();
      const commands = [mirror, { ...mirror, key: id() }];
      const attempts = await Promise.allSettled([
        a.write(commands[0]),
        b.write(commands[1]),
      ]);
      const successes = attempts.filter((r) => r.status === "fulfilled");
      expect(successes).toHaveLength(1);
      const won = successes[0]!.value;
      const exact = commands.find((c) => c.key === won.key)!;
      expect(await b.write(exact)).toEqual(won);
      await expect(a.write({ ...root, key: won.key })).rejects.toThrow(
        "conflict",
      );
      const v = await a.read();
      expect(v).toMatchObject({ l: 2, debtChange: -20000, total: 0 });
      expect(v.rows.find((r) => r.related === source.id)?.id).toBe(won.id);
      for (const table of ["operations", "events", "receipts", "audit"])
        expect(
          (await admin.query("select * from ledger." + table)).rowCount,
        ).toBe(2);
      await b.write({ ...root, key: id() });
      expect((await a.read()).debtChange).toBe(-40000);
    }),
  30000,
);

test(
  "unchanged amount cannot rescue a stale reference",
  () =>
    isolated(async (_, connect) => {
      const l = new Ledger(connect(), principal);
      await seed(l);
      const before = await l.read(),
        original = before.rows.find((r) => r.kind === "repayment")!;
      const mate = {
        ...payment("card"),
        planRev: before.plans!.rev,
        planMonth: "2026-12",
        categoryId: null,
        payment: "counterpart",
        related: original.id,
        relatedRev: original.rev,
      };
      await l.write({
        action: "edit",
        key: id(),
        id: original.id,
        rev: original.rev,
        category: "Changed",
        planRev: before.plans!.rev,
        planMonth: "2026-12",
        categoryId: null,
      });
      const changed = await l.read();
      await expect(l.write(mate)).rejects.toThrow("conflict");
      expect(await l.read()).toEqual(changed);
      await l.write({ ...mate, relatedRev: original.rev + 1 });
      expect(await l.read()).toMatchObject({
        debtChange: 33000,
        total: 236000,
        l: before.l + 2,
      });
    }),
  30000,
);

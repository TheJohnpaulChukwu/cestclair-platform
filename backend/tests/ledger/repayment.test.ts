import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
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
      const l = new LedgerService(connect(), principal);
      const base = payment("card");
      for (const extra of [
        {},
        { payment: "counterpart" },
        { payment: "independent", related: id() },
        { payment: "counterpart", related: id() },
        { payment: "independent", relatedRev: 1 },
        { payment: "independent", kind: "transfer" },
      ]) {
        await expect(
          l.submitTransactionCommand({ ...base, ...extra }),
        ).rejects.toThrow("invalid");
      }
      expect(
        (await admin.query("select * from ledger.operations")).rowCount,
      ).toBe(0);
      expect((await l.getLedgerSnapshot()).l).toBe(0);
    }),
  30000,
);

test.each(["chequing", "card"])(
  "exactly one matching operation wins with %s first",
  (first) =>
    isolated(async (admin, connect) => {
      const a = new LedgerService(connect(), principal),
        b = new LedgerService(connect(), principal);
      const root = { ...payment(first), payment: "independent" };
      const source = await a.submitTransactionCommand(root);
      const mirror = {
        ...payment(first === "card" ? "chequing" : "card"),
        payment: "counterpart",
        related: source.id,
        relatedRev: 1,
      };
      await expect(
        new LedgerService(connect(other), other).submitTransactionCommand(
          mirror,
        ),
      ).rejects.toThrow();
      const commands = [mirror, { ...mirror, key: id() }];
      const attempts = await Promise.allSettled([
        a.submitTransactionCommand(commands[0]),
        b.submitTransactionCommand(commands[1]),
      ]);
      const successes = attempts.filter((r) => r.status === "fulfilled");
      expect(successes).toHaveLength(1);
      const won = successes[0]!.value;
      const exact = commands.find((c) => c.key === won.key)!;
      expect(await b.submitTransactionCommand(exact)).toEqual(won);
      await expect(
        a.submitTransactionCommand({ ...root, key: won.key }),
      ).rejects.toThrow("conflict");
      const v = await a.getLedgerSnapshot();
      expect(v).toMatchObject({ l: 2, debtChange: -20000, total: 0 });
      expect(v.rows.find((r) => r.related === source.id)?.id).toBe(won.id);
      for (const table of ["operations", "events", "receipts", "audit"])
        expect(
          (await admin.query("select * from ledger." + table)).rowCount,
        ).toBe(2);
      await b.submitTransactionCommand({ ...root, key: id() });
      expect((await a.getLedgerSnapshot()).debtChange).toBe(-40000);
    }),
  30000,
);

test(
  "unchanged amount cannot rescue a stale reference",
  () =>
    isolated(async (_, connect) => {
      const l = new LedgerService(connect(), principal);
      await seed(l);
      const before = await l.getLedgerSnapshot(),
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
      await l.submitTransactionCommand({
        action: "edit",
        key: id(),
        id: original.id,
        rev: original.rev,
        category: "Changed",
        planRev: before.plans!.rev,
        planMonth: "2026-12",
        categoryId: null,
      });
      const changed = await l.getLedgerSnapshot();
      await expect(l.submitTransactionCommand(mate)).rejects.toThrow(
        "conflict",
      );
      expect(await l.getLedgerSnapshot()).toEqual(changed);
      await l.submitTransactionCommand({
        ...mate,
        relatedRev: original.rev + 1,
      });
      expect(await l.getLedgerSnapshot()).toMatchObject({
        debtChange: 33000,
        total: 236000,
        l: before.l + 2,
      });
    }),
  30000,
);

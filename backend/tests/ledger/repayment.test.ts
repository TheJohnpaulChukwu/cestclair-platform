import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";
import { seedFinancialWorkspace } from "../support/financial-workspace.seed.js";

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
    withIsolatedLedger(async (admin, connect) => {
      const ledger = new LedgerService(connect(), ownerId);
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
          ledger.submitTransactionCommand({ ...base, ...extra }),
        ).rejects.toThrow("invalid");
      }
      expect(
        (await admin.query("select * from ledger.operations")).rowCount,
      ).toBe(0);
      expect((await ledger.getLedgerSnapshot()).l).toBe(0);
    }),
  30000,
);

test.each(["chequing", "card"])(
  "exactly one matching operation wins with %s first",
  (first) =>
    withIsolatedLedger(async (admin, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId),
        secondLedger = new LedgerService(connect(), ownerId);
      const root = { ...payment(first), payment: "independent" };
      const source = await primaryLedger.submitTransactionCommand(root);
      const mirror = {
        ...payment(first === "card" ? "chequing" : "card"),
        payment: "counterpart",
        related: source.id,
        relatedRev: 1,
      };
      await expect(
        new LedgerService(
          connect(otherOwnerId),
          otherOwnerId,
        ).submitTransactionCommand(mirror),
      ).rejects.toThrow();
      const commands = [mirror, { ...mirror, key: id() }];
      const attempts = await Promise.allSettled([
        primaryLedger.submitTransactionCommand(commands[0]),
        secondLedger.submitTransactionCommand(commands[1]),
      ]);
      const successes = attempts.filter((r) => r.status === "fulfilled");
      expect(successes).toHaveLength(1);
      const won = successes[0]!.value;
      const exact = commands.find((c) => c.key === won.key)!;
      expect(await secondLedger.submitTransactionCommand(exact)).toEqual(won);
      await expect(
        primaryLedger.submitTransactionCommand({ ...root, key: won.key }),
      ).rejects.toThrow("conflict");
      const snapshot = await primaryLedger.getLedgerSnapshot();
      expect(snapshot).toMatchObject({ l: 2, debtChange: -20000, total: 0 });
      expect(snapshot.rows.find((r) => r.related === source.id)?.id).toBe(
        won.id,
      );
      for (const table of ["operations", "events", "receipts", "audit"])
        expect(
          (await admin.query("select * from ledger." + table)).rowCount,
        ).toBe(2);
      await secondLedger.submitTransactionCommand({ ...root, key: id() });
      expect((await primaryLedger.getLedgerSnapshot()).debtChange).toBe(-40000);
    }),
  30000,
);

test(
  "unchanged amount cannot rescue a stale reference",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(ledger);
      const before = await ledger.getLedgerSnapshot(),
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
      await ledger.submitTransactionCommand({
        action: "edit",
        key: id(),
        id: original.id,
        rev: original.rev,
        category: "Changed",
        planRev: before.plans!.rev,
        planMonth: "2026-12",
        categoryId: null,
      });
      const changed = await ledger.getLedgerSnapshot();
      await expect(ledger.submitTransactionCommand(mate)).rejects.toThrow(
        "conflict",
      );
      expect(await ledger.getLedgerSnapshot()).toEqual(changed);
      await ledger.submitTransactionCommand({
        ...mate,
        relatedRev: original.rev + 1,
      });
      expect(await ledger.getLedgerSnapshot()).toMatchObject({
        debtChange: 33000,
        total: 236000,
        l: before.l + 2,
      });
    }),
  30000,
);

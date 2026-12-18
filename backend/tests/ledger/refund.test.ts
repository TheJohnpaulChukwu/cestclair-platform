import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { isolated, principal, other } from "../support/manual-fixture.js";
import { seed } from "../support/seed.js";

const refund = (categoryId: string | null) => ({
  action: "add",
  key: id(),
  kind: "refund",
  account: "card",
  merchant: "Return",
  date: "2026-12-10",
  currency: "CAD",
  category: "Dining",
  categoryId,
  planMonth: "2026-12",
  planRev: 5,
  cents: 15000,
});
test.each([12500, 14999])(
  "linked refund refuses stale purchase at %i cents without durable changes",
  (cents) =>
    isolated(async (admin, connect) => {
      const a = new LedgerService(connect(), principal),
        b = new LedgerService(connect(), principal);
      await seed(a);
      const row = (await a.getLedgerSnapshot()).rows.find(
        (r) => r.merchant === "Juniper Table",
      )!;
      const command = {
        ...refund(row.categoryId),
        related: row.id,
        relatedRev: row.rev,
      };
      await b.submitTransactionCommand({
        action: "edit",
        id: row.id,
        rev: row.rev,
        key: id(),
        reason: "receipt",
        cents,
      });
      async function durable() {
        const tables = [];
        for (const table of [
          "events",
          "operations",
          "receipts",
          "audit",
          "owners",
          "plans",
          "cancelled",
        ])
          tables.push(
            (
              await admin.query(
                "select to_jsonb(t) as data from ledger." +
                  table +
                  " t order by 1",
              )
            ).rows,
          );
        return tables;
      }
      const before = await durable(),
        v = await b.getLedgerSnapshot();
      expect(v).toMatchObject({
        l: 12,
        r: 17,
        total: 221000 + cents,
        debtChange: 18000 + cents,
      });
      await expect(a.submitTransactionCommand(command)).rejects.toThrow(
        "conflict",
      );
      await expect(
        a.submitTransactionCommand({
          ...refund(row.categoryId),
          related: row.id,
        }),
      ).rejects.toThrow("invalid");
      await expect(
        a.submitTransactionCommand({
          ...refund(row.categoryId),
          relatedRev: 1,
        }),
      ).rejects.toThrow("invalid");
      await expect(
        a.submitTransactionCommand({
          ...command,
          related: v.rows.find((r) => r.kind === "income")!.id,
        }),
      ).rejects.toThrow();
      await expect(
        new LedgerService(connect(other), other).submitTransactionCommand({
          ...command,
          relatedRev: 2,
        }),
      ).rejects.toThrow();
      expect(await durable()).toEqual(before);
      expect(await a.getLedgerSnapshot()).toEqual(v);
      const accepted = { ...command, key: id(), relatedRev: 2 };
      const receipt = await a.submitTransactionCommand(accepted);
      expect(await b.getLedgerSnapshot()).toMatchObject({
        l: 13,
        r: 18,
        total: v.total - 15000,
        debtChange: v.debtChange - 15000,
      });
      await b.submitTransactionCommand({
        action: "edit",
        id: row.id,
        rev: 2,
        key: id(),
        category: "Lunch",
        planMonth: "2026-12",
        planRev: 5,
        categoryId: null,
      });
      const saved = await durable();
      expect(await b.submitTransactionCommand(accepted)).toEqual(receipt);
      await expect(
        a.submitTransactionCommand({ ...accepted, relatedRev: 3 }),
      ).rejects.toThrow("conflict");
      expect(await durable()).toEqual(saved);
      const standalone = refund(row.categoryId);
      const posted = await a.submitTransactionCommand(standalone);
      expect(await b.submitTransactionCommand(standalone)).toEqual(posted);
      expect(
        (await b.getLedgerSnapshot()).rows.find((r) => r.id === posted.id)
          ?.related,
      ).toBeNull();
    }),
  30000,
);

test.each([true, false])(
  "serialize purchase correction and refund, correction first %s",
  (correctionFirst) =>
    isolated(async (_, connect) => {
      const normal = new LedgerService(connect(), principal);
      await seed(normal);
      const row = (await normal.getLedgerSnapshot()).rows.find(
        (r) => r.merchant === "Juniper Table",
      )!;
      const link = {
        ...refund(row.categoryId),
        related: row.id,
        relatedRev: row.rev,
      };
      const edit = {
        action: "edit",
        key: id(),
        id: row.id,
        rev: row.rev,
        category: "Lunch",
        planMonth: "2026-12",
        planRev: 5,
        categoryId: null,
      };
      const entered = latch(),
        release = latch();
      const first = new LedgerService(connect(), principal, {
        locked: async () => {
          entered.resolve();
          await release.promise;
        },
      });
      const winner = first.submitTransactionCommand(
        correctionFirst ? edit : link,
      );
      await entered.promise;
      const next = normal.submitTransactionCommand(
        correctionFirst ? link : edit,
      );
      release.resolve();
      const results = await Promise.allSettled([winner, next]);
      expect(results.map((r) => r.status)).toEqual([
        "fulfilled",
        correctionFirst ? "rejected" : "fulfilled",
      ]);
      expect(await normal.getLedgerSnapshot()).toMatchObject(
        correctionFirst
          ? { l: 12, total: 236000, debtChange: 33000 }
          : { l: 13, total: 221000, debtChange: 18000 },
      );
    }),
  30000,
);

function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
test(
  "interrupted linked refund rolls back, lost acknowledgement replays once",
  () =>
    isolated(async (_, connect) => {
      const ledger = new LedgerService(connect(), principal);
      await seed(ledger);
      const before = await ledger.getLedgerSnapshot(),
        row = before.rows.find((r) => r.merchant === "Juniper Table")!;
      const c = {
        ...refund(row.categoryId),
        related: row.id,
        relatedRev: row.rev,
      };
      async function interrupt() {
        throw Error("interrupted");
      }
      await expect(
        new LedgerService(connect(), principal, {
          beforeCommit: interrupt,
        }).submitTransactionCommand(c),
      ).rejects.toThrow("rolled-back");
      expect(await ledger.getLedgerSnapshot()).toEqual(before);
      expect(await ledger.getOperationReceipt(c.key)).toBeNull();
      await expect(
        new LedgerService(connect(), principal, {
          afterCommit: interrupt,
        }).submitTransactionCommand(c),
      ).rejects.toThrow();
      const committed = await ledger.getOperationReceipt(c.key);
      expect(committed).toMatchObject({ l: 12, r: 17 });
      expect(await ledger.submitTransactionCommand(c)).toEqual(committed);
      expect(await ledger.getLedgerSnapshot()).toMatchObject({
        l: 12,
        r: 17,
        total: 221000,
        debtChange: 18000,
      });
    }),
  30000,
);

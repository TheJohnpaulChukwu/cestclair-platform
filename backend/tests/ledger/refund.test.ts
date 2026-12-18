import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";
import { seedFinancialWorkspace } from "../support/financial-workspace.seed.js";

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
    withIsolatedLedger(async (admin, connect) => {
      const primaryLedger = new LedgerService(connect(), ownerId),
        secondLedger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(primaryLedger);
      const row = (await primaryLedger.getLedgerSnapshot()).rows.find(
        (r) => r.merchant === "Juniper Table",
      )!;
      const command = {
        ...refund(row.categoryId),
        related: row.id,
        relatedRev: row.rev,
      };
      await secondLedger.submitTransactionCommand({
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
        snapshot = await secondLedger.getLedgerSnapshot();
      expect(snapshot).toMatchObject({
        l: 12,
        r: 17,
        total: 221000 + cents,
        debtChange: 18000 + cents,
      });
      await expect(
        primaryLedger.submitTransactionCommand(command),
      ).rejects.toThrow("conflict");
      await expect(
        primaryLedger.submitTransactionCommand({
          ...refund(row.categoryId),
          related: row.id,
        }),
      ).rejects.toThrow("invalid");
      await expect(
        primaryLedger.submitTransactionCommand({
          ...refund(row.categoryId),
          relatedRev: 1,
        }),
      ).rejects.toThrow("invalid");
      await expect(
        primaryLedger.submitTransactionCommand({
          ...command,
          related: snapshot.rows.find((r) => r.kind === "income")!.id,
        }),
      ).rejects.toThrow();
      await expect(
        new LedgerService(
          connect(otherOwnerId),
          otherOwnerId,
        ).submitTransactionCommand({
          ...command,
          relatedRev: 2,
        }),
      ).rejects.toThrow();
      expect(await durable()).toEqual(before);
      expect(await primaryLedger.getLedgerSnapshot()).toEqual(snapshot);
      const accepted = { ...command, key: id(), relatedRev: 2 };
      const receipt = await primaryLedger.submitTransactionCommand(accepted);
      expect(await secondLedger.getLedgerSnapshot()).toMatchObject({
        l: 13,
        r: 18,
        total: snapshot.total - 15000,
        debtChange: snapshot.debtChange - 15000,
      });
      await secondLedger.submitTransactionCommand({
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
      expect(await secondLedger.submitTransactionCommand(accepted)).toEqual(
        receipt,
      );
      await expect(
        primaryLedger.submitTransactionCommand({ ...accepted, relatedRev: 3 }),
      ).rejects.toThrow("conflict");
      expect(await durable()).toEqual(saved);
      const standalone = refund(row.categoryId);
      const posted = await primaryLedger.submitTransactionCommand(standalone);
      expect(await secondLedger.submitTransactionCommand(standalone)).toEqual(
        posted,
      );
      expect(
        (await secondLedger.getLedgerSnapshot()).rows.find(
          (r) => r.id === posted.id,
        )?.related,
      ).toBeNull();
    }),
  30000,
);

test.each([true, false])(
  "serialize purchase correction and refund, correction first %s",
  (correctionFirst) =>
    withIsolatedLedger(async (_, connect) => {
      const normal = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(normal);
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
      const first = new LedgerService(connect(), ownerId, {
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
    withIsolatedLedger(async (_, connect) => {
      const ledger = new LedgerService(connect(), ownerId);
      await seedFinancialWorkspace(ledger);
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
        new LedgerService(connect(), ownerId, {
          beforeCommit: interrupt,
        }).submitTransactionCommand(c),
      ).rejects.toThrow("rolled-back");
      expect(await ledger.getLedgerSnapshot()).toEqual(before);
      expect(await ledger.getOperationReceipt(c.key)).toBeNull();
      await expect(
        new LedgerService(connect(), ownerId, {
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

import { expect, test } from "vitest";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../../support/ledger-test-environment.js";
import {
  migrate,
  checkSchema,
} from "../../../src/infrastructure/database/schema.migrations.js";
import { LedgerService } from "../../../src/ledger/ledger.service.js";
import { randomUUID } from "node:crypto";
test("upgrade preserves legacy purchase and recovers receipts only for the same owner", async () => {
  await withIsolatedLedger(async (admin, connect) => {
    await migrate(admin, 1);
    await admin.query("insert into ledger.owners(owner) values($1),($2)", [
      ownerId,
      otherOwnerId,
    ]);
    await admin.query(
      "insert into ledger.events(owner,id,effective,merchant,category,cents,rev) values($1,$2,'2026-12-31','Cafe','Dining',2000,1)",
      [ownerId, randomUUID()],
    );
    await expect(checkSchema(admin)).rejects.toThrow();
    await migrate(admin);
    await admin.query("reset role");
    const pool = connect(),
      ledger = new LedgerService(pool, ownerId);
    expect((await ledger.getLedgerSnapshot()).total).toBe(2000);
    const key = randomUUID();
    const receipt = await ledger.submitTransactionCommand({
      action: "add",
      key,
      merchant: "Shop",
      date: "2026-12-31",
      currency: "CAD",
      category: "Home",
      cents: 123,
    });
    expect(
      await new LedgerService(connect(), ownerId).getOperationReceipt(key),
    ).toEqual(receipt);
    expect(
      await new LedgerService(
        connect(otherOwnerId),
        otherOwnerId,
      ).getOperationReceipt(key),
    ).toBeNull();
    await expect(ledger.getOperationReceipt("bad")).rejects.toThrow("invalid");
  }, false);
}, 30000);
test.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
  "seeded schema %i reaches the current revision and reapplies cleanly",
  (start) =>
    withIsolatedLedger(async (admin, connect) => {
      await migrate(admin, start);
      await admin.query("insert into ledger.owners(owner) values($1)", [
        ownerId,
      ]);
      const id = randomUUID();
      await admin.query(
        "insert into ledger.events(owner,id,effective,merchant,category,cents,rev) values($1,$2,'2024-02-29','Example','Trip',2301,1)",
        [ownerId, id],
      );
      await migrate(admin);
      await migrate(admin);
      await checkSchema(admin);
      await admin.query("reset role");
      const ledger = new LedgerService(connect(), ownerId);
      const edit = await ledger.submitTransactionCommand({
        action: "edit",
        key: randomUUID(),
        id,
        reason: "Example",
        rev: 1,
        cents: 2100,
      });
      await ledger.submitTransactionCommand({
        action: "undo",
        key: randomUUID(),
        id,
        reason: "Restore",
        rev: 2,
        operation: edit.key,
      });
      expect((await ledger.getLedgerSnapshot()).rows[0]).toMatchObject({
        id,
        date: "2024-02-29",
        rev: 3,
        category: "Trip",
        cents: 2301,
      });
    }, false),
  30000,
);

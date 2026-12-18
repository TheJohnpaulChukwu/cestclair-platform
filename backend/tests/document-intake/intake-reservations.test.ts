import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
  latch,
} from "../support/ledger-test-environment.js";
import {
  calculateReservationBytes,
  uploadManifestSchema,
} from "../../src/document-intake/batch.contract.js";
import { acceptDocumentUpload } from "../../src/document-intake/document.service.js";
import {
  reserveUploadBatch,
  getUploadBatch,
} from "../../src/document-intake/batch.service.js";
import { localStorage } from "../../src/infrastructure/storage/local-storage.adapter.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  migrate,
  checkSchema,
} from "../../src/infrastructure/database/schema.migrations.js";
import { postTransaction } from "../../src/ledger/posting.service.js";
import { manualTransactionCommandSchema } from "../../../shared/contracts/manual-transactions.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";

const MiB = 1024 * 1024;
const origin = "https://localhost";
function selection(...sizes: number[]) {
  return uploadManifestSchema.parse({
    key: randomUUID(),
    slots: sizes.map((size) => ({ key: randomUUID(), format: "pdf", size })),
  });
}
test("exact reservation ceilings and duplicate operation keys", () => {
  expect(calculateReservationBytes(selection(12 * MiB))).toBe(12 * MiB);
  expect(calculateReservationBytes(selection(...Array(10).fill(6 * MiB)))).toBe(
    60 * MiB,
  );
  for (const sizes of [
    [12 * MiB + 1],
    [...Array(5).fill(12 * MiB), 1],
    Array(11).fill(1),
  ])
    expect(() => calculateReservationBytes(selection(...sizes))).toThrow(
      "size",
    );
  const input = selection(1);
  input.slots[0]!.key = input.key;
  expect(() => calculateReservationBytes(input)).toThrow("conflict");
});
test(
  "parallel reservations cannot overbook, cross owners or extend the deadline",
  () =>
    withIsolatedLedger(async (_admin, connect) => {
      let now = 1000;
      const ctx = {
        owner: ownerId,
        pool: connect(),
        origin,
        clock: () => now,
      };
      const full = () => selection(...Array(5).fill(12 * MiB));
      const first = full();
      const batch = await reserveUploadBatch(ctx, first);
      const outcomes = await Promise.allSettled(
        Array.from({ length: 4 }, () => reserveUploadBatch(ctx, full())),
      );
      expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
      expect(
        outcomes.find((o) => o.status === "rejected")?.reason.message,
      ).toBe("size");
      expect(await reserveUploadBatch(ctx, first)).toEqual(batch);
      const stranger = {
        ...ctx,
        pool: connect(otherOwnerId),
        owner: otherOwnerId,
      };
      await expect(getUploadBatch(stranger, batch.id)).rejects.toThrow(
        "missing",
      );
      await expect(reserveUploadBatch(stranger, first)).resolves.toMatchObject({
        received: 0,
      });
      await expect(
        ctx.pool.query("delete from ledger.import_jobs"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        ctx.pool.query(
          "insert into ledger.import_batches(owner,operation,manifest,reserved,created,expires) values($1,$2,'{}',1,0,604800000)",
          [otherOwnerId, randomUUID()],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      now = batch.expires;
      expect((await reserveUploadBatch(ctx, first)).expires).toBe(now);
      expect((await reserveUploadBatch(ctx, full())).expires).toBe(
        now + 604800000,
      );
    }),
  15000,
);
test(
  "the third transfer cannot start and expired work cannot finish",
  () =>
    withIsolatedLedger(async (_admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-lane-"));
      const store = await localStorage(root, ownerId);
      let now = 100;
      const ctx = {
        owner: ownerId,
        pool: connect(),
        origin,
        clock: () => now,
      };
      const batch = await reserveUploadBatch(ctx, selection(5, 5, 5));
      const release = latch();
      const starts = [latch(), latch()];
      const transfer = (i: number) =>
        acceptDocumentUpload(
          ctx,
          store,
          batch.id,
          batch.slots[i]!.key,
          undefined,
          async (item, key) => {
            starts[i]?.resolve();
            await release.promise;
            async function* content() {
              yield Buffer.from("%PDF-");
            }
            return store.stage(key, content(), item.size);
          },
        );
      const pending = Promise.allSettled([transfer(0), transfer(1)]);
      try {
        await Promise.all(starts.map((s) => s.promise));
        await expect(transfer(2)).rejects.toThrow("busy");
        now = batch.expires;
        release.resolve();
        expect((await pending).map((o) => o.status)).toEqual([
          "rejected",
          "rejected",
        ]);
        await expect(transfer(2)).rejects.toThrow("closed");
        expect(await store.keys()).toEqual([]);
        expect((await getUploadBatch(ctx, batch.id)).received).toBe(0);
      } finally {
        release.resolve();
        await pending;
        await rm(root, { recursive: true, force: true });
      }
    }),
  15000,
);
test(
  "failed upgrade rolls back before v9 receipt replay on v10",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await migrate(admin, 9);
      await admin.query("insert into ledger.owners(owner) values($1)", [
        ownerId,
      ]);
      const pool = connect(),
        db = await pool.connect();
      const input = manualTransactionCommandSchema.parse({
        action: "add",
        key: randomUUID(),
        date: "2026-12-01",
        merchant: "Sample",
        category: "Home",
        cents: 100,
        currency: "CAD",
      });
      const old = await (async () => {
        try {
          await db.query("begin");
          const value = await postTransaction(db, ownerId, input);
          await db.query("commit");
          return value;
        } finally {
          db.release(true);
        }
      })();
      await admin.query("create table ledger.import_jobs(dummy int)");
      await expect(migrate(admin)).rejects.toMatchObject({ code: "42P07" });
      await checkSchema(admin, 9);
      expect(
        (
          await admin.query(
            "select to_regclass('ledger.import_batches') as name",
          )
        ).rows[0].name,
      ).toBeNull();
      await admin.query("drop table ledger.import_jobs");
      await migrate(admin);
      await migrate(admin);
      const ledger = new LedgerService(pool, ownerId);
      expect(await ledger.submitTransactionCommand(input)).toEqual(old);
      await expect(
        reserveUploadBatch(
          { origin, owner: ownerId, pool },
          { ...selection(1), key: input.key },
        ),
      ).rejects.toThrow("conflict");
      expect((await ledger.getLedgerSnapshot()).total).toBe(100);
    }, false),
  15000,
);

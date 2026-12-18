import {
  closePool,
  withConnection,
} from "../../../src/infrastructure/database/connection.manager.js";
import { test, expect, vi } from "vitest";
import { withIsolatedLedger } from "../../support/ledger-test-environment.js";
import { transaction } from "../../../src/infrastructure/database/transaction.manager.js";
test(
  "every transaction bounds statements and returns its client after rollback",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const pool = connect();
      for (let i = 0; i < 6; i++) {
        await expect(
          transaction(pool, async (db) => {
            const { rows } = await db.query("show statement_timeout");
            expect(rows[0].statement_timeout).toBe("5s");
            throw Error("synthetic rollback");
          }),
        ).rejects.toThrow("synthetic rollback");
      }
      expect(pool.totalCount).toBe(1);
      expect(pool.idleCount).toBe(1);
      expect(pool.waitingCount).toBe(0);
    }),
  15000,
);

test(
  "late checkout is discarded and shutdown drains borrowed clients",
  () =>
    withIsolatedLedger(async (_, connect) => {
      const pool = connect();
      const controller = new AbortController();
      const work = vi.fn();
      const pending = withConnection(pool, work, controller.signal);
      controller.abort(new Error("expired"));
      await expect(pending).rejects.toThrow("expired");
      expect(work).not.toHaveBeenCalled();
      expect(pool.totalCount).toBe(0);
      const client = await pool.connect();
      const closing = closePool(pool);
      expect(pool.ended).toBe(false);
      client.release();
      await closing;
      expect(pool.ended).toBe(true);
      expect(pool.totalCount).toBe(0);
    }),
  15000,
);

test(
  "a deferred failure at commit discards the client and never replays the operation",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await admin.query(
        "create table ledger.commit_probe (id int unique deferrable initially deferred); grant insert on ledger.commit_probe to ledger_writer",
      );
      const pool = connect();
      let attempts = 0;
      await expect(
        transaction(pool, async (db) => {
          attempts++;
          await db.query("insert into ledger.commit_probe values(1),(1)");
        }),
      ).rejects.toMatchObject({ code: "23505" });
      expect(attempts).toBe(1);
      expect(pool.totalCount).toBe(0);
      expect(
        (await admin.query("select * from ledger.commit_probe")).rowCount,
      ).toBe(0);
      expect((await pool.query("select 1")).rowCount).toBe(1);
    }),
  15000,
);

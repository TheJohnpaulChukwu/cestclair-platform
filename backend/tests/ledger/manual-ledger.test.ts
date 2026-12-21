import { closePool } from "../../src/infrastructure/database/connection.manager.js";
import { latch } from "../support/ledger-test-environment.js";
import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { once } from "node:events";
import { fork, execFileSync } from "node:child_process";
import type pg from "pg";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { selectLatestSnapshot } from "../../../shared/contracts/manual-transactions.js";
const purchase = () => ({
  action: "add",
  key: randomUUID(),
  date: "2026-12-31",
  currency: "CAD",
  category: "Dining",
  merchant: "Dinner at O'Neil",
  cents: 2000,
});
const correction = (id: string, rev = 1, cents = 1800) => ({
  action: "edit",
  id,
  key: randomUUID(),
  rev,
  cents,
  reason: "Receipt correction",
});
const undo = (id: string, operation: string, rev = 2) => ({
  action: "undo",
  id,
  key: randomUUID(),
  rev,
  operation,
  reason: "Restore original",
});
async function stored(db: pg.Client, cents: number, revision: number) {
  const row = (
    await db.query(
      `select l::int,r::int,
 (select count(*)::int from ledger.events where owner=$1) events,
 (select max(rev)::int from ledger.events where owner=$1) rev,
 (select sum(cents)::int from ledger.events where owner=$1) cents,
 (select count(*)::int from ledger.audit where owner=$1) audits,
 (select count(*)::int from ledger.receipts where owner=$1) receipts from ledger.owners where owner=$1`,
      [ownerId],
    )
  ).rows[0];
  expect(row).toEqual({
    l: revision,
    r: revision,
    events: revision ? 1 : 0,
    rev: revision || null,
    cents: cents || null,
    audits: revision,
    receipts: revision,
  });
  console.info("stored", JSON.stringify(row));
}
test("DIN-1 resolves a lost reply after client restart and preserves correction and undo", async () => {
  await withIsolatedLedger(async (admin, connect) => {
    const pool = connect();
    const primaryLedger = new LedgerService(pool, ownerId),
      secondLedger = new LedgerService(connect(), ownerId);
    const dir = mkdtempSync("/tmp/cc-session-");
    // A new process each time. No response reaches the initiating client.
    function restart(request: unknown) {
      return JSON.parse(
        execFileSync(
          process.execPath,
          ["backend/tests/ledger/manual-client.mjs", dir],
          {
            input: JSON.stringify(request),
            encoding: "utf8",
          },
        ),
      );
    }
    try {
      const k = purchase();
      const client = fork("backend/tests/ledger/manual-client.mjs", [dir], {
        execArgv: [],
      });
      try {
        const intent = once(client, "message", {
          signal: AbortSignal.timeout(3000),
        });
        client.send({ send: k });
        const [pending] = await intent;
        const lost = new LedgerService(pool, ownerId, {
          afterCommit: async () => {
            throw Error("lost response");
          },
        });
        await expect(lost.submitTransactionCommand(pending)).rejects.toThrow(
          "unknown",
        );
        await stored(admin, 2000, 1);
        expect(client.connected).toBe(true);
      } finally {
        if (client.exitCode === null) {
          const stopped = once(client, "exit");
          client.kill();
          await stopped;
        }
      }
      expect(restart({ send: purchase() })).toEqual({ blocked: true });
      const recovered = await primaryLedger.submitTransactionCommand(
        restart({ resume: true }),
      );
      expect(recovered).toMatchObject({
        key: k.key,
        rev: 1,
        l: 1,
        r: 1,
        cents: 2000,
      });
      expect(restart({ ack: randomUUID() })).toEqual({ blocked: true });
      expect(restart({ ack: k.key })).toEqual({ saved: true });
      await stored(admin, 2000, 1);
      const before = await secondLedger.getLedgerSnapshot();
      expect(before.rows[0]).toMatchObject({
        category: "Dining",
        merchant: k.merchant,
        date: k.date,
        cents: 2000,
      });
      const fix = correction(recovered.id);
      const receipt = await secondLedger.submitTransactionCommand(fix);
      expect(receipt).toMatchObject({ rev: 2, cents: 1800, l: 2, r: 2 });
      await stored(admin, 1800, 2);
      await expect(
        primaryLedger.submitTransactionCommand(correction(recovered.id)),
      ).rejects.toThrow("conflict");
      await expect(
        primaryLedger.submitTransactionCommand({ ...k, cents: 1999 }),
      ).rejects.toThrow("conflict");
      expect(await primaryLedger.submitTransactionCommand(k)).toEqual(
        recovered,
      );
      await stored(admin, 1800, 2);
      const current = await primaryLedger.getLedgerSnapshot();
      expect(selectLatestSnapshot(current, before)).toEqual(current);
      expect(current.total).toBe(1800);
      await primaryLedger.submitTransactionCommand(undo(recovered.id, fix.key));
      await closePool(pool);
      const fresh = await new LedgerService(
        connect(),
        ownerId,
      ).getLedgerSnapshot();
      expect(fresh).toMatchObject({
        l: 3,
        r: 3,
        total: 2000,
        rows: [{ rev: 3, cents: 2000 }],
      });
      await stored(admin, 2000, 3);
      const audit = (
        await admin.query(
          "select action,previous,cents,compensates,affected_month,reason from ledger.audit order by rev",
        )
      ).rows;
      expect(audit).toMatchObject([
        { action: "add", previous: null, cents: "2000" },
        { action: "edit", previous: "2000", cents: "1800", reason: fix.reason },
        {
          action: "undo",
          previous: "1800",
          cents: "2000",
          compensates: fix.key,
          affected_month: "2026-12",
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}, 30000);
test("DIN-1 database refusals roll back every stage and permit exact retry", async () => {
  await withIsolatedLedger(async (admin, connect) => {
    const ledger = new LedgerService(connect(), ownerId),
      k = purchase();
    for (const grant of [
      "INSERT ON ledger.events",
      "UPDATE(l,r) ON ledger.owners",
      "INSERT ON ledger.audit",
      "INSERT ON ledger.receipts",
    ]) {
      await admin.query("REVOKE " + grant + " FROM ledger_writer");
      await expect(ledger.submitTransactionCommand(k)).rejects.toThrow(
        "rolled-back",
      );
      await stored(admin, 0, 0);
      await admin.query("GRANT " + grant + " TO ledger_writer");
    }
    await ledger.submitTransactionCommand(k);
    await stored(admin, 2000, 1);
  });
}, 30000);
test("DIN-2 correction between statement reads cannot tear a view", async () => {
  await withIsolatedLedger(async (_, connect) => {
    const primaryLedger = new LedgerService(connect(), ownerId),
      secondLedger = new LedgerService(connect(), ownerId);
    const original = await primaryLedger.submitTransactionCommand(purchase());
    const split = new LedgerService(connect(), ownerId, {
      afterVersion: async () => {
        await secondLedger.submitTransactionCommand(correction(original.id));
      },
    });
    const old = await split.getLedgerSnapshot();
    expect(old).toMatchObject({
      l: 1,
      r: 1,
      total: 2000,
      rows: [{ rev: 1, cents: 2000 }],
    });
    const fresh = await primaryLedger.getLedgerSnapshot();
    expect(fresh).toMatchObject({
      l: 2,
      r: 2,
      total: 1800,
      rows: [{ rev: 2, cents: 1800 }],
    });
    expect(selectLatestSnapshot(fresh, old)).toEqual(fresh);
    expect(selectLatestSnapshot(old, fresh)).toEqual(fresh);
    expect(selectLatestSnapshot({ ...fresh, r: 3 }, fresh).r).toBe(3);
  });
}, 30000);
test.each([1800, 1900, 2000])(
  "DIN-2 waiting writer after %i validates committed state",
  async (first) => {
    await withIsolatedLedger(async (admin, connect) => {
      const secondLedger = new LedgerService(connect(), ownerId);
      const init = purchase();
      const same = first === 2000;
      const id = same
        ? ""
        : (await secondLedger.submitTransactionCommand(init)).id;
      const locked = latch(),
        allow = latch();
      const primaryLedger = new LedgerService(connect(), ownerId, {
        locked: async () => {
          locked.resolve();
          await allow.promise;
        },
      });
      const one = primaryLedger.submitTransactionCommand(
        same ? init : correction(id, 1, first),
      );
      await locked.promise;
      const two = secondLedger.submitTransactionCommand(
        same ? init : correction(id, 1, first === 1800 ? 1900 : 1800),
      );
      const results = Promise.allSettled([one, two]);
      let waiting = false;
      try {
        for (let i = 0; i < 60 && !waiting; i++) {
          waiting =
            (
              await admin.query(
                "select count(*)::int n from pg_stat_activity where usename=$1 and wait_event_type='Lock'",
                [ownerId],
              )
            ).rows[0].n > 0;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 3));
        }
      } finally {
        allow.resolve();
      }
      const [winner, second] = await results;
      expect(waiting).toBe(true);
      expect(winner.status).toBe("fulfilled");
      if (same) expect(second).toEqual(winner);
      else
        expect(second).toMatchObject({
          status: "rejected",
          reason: { message: "conflict" },
        });
      await stored(admin, first, same ? 1 : 2);
    });
  },
  30000,
);
test("DIN-2 foreign, closed and stale undo refused even with a known key", async () => {
  await withIsolatedLedger(async (admin, connect) => {
    const pool = connect(),
      primaryLedger = new LedgerService(pool, ownerId),
      foreign = connect(otherOwnerId);
    const k = purchase(),
      row = await primaryLedger.submitTransactionCommand(k);
    await expect(
      new LedgerService(pool, otherOwnerId).submitTransactionCommand(k),
    ).rejects.toThrow("denied");
    await expect(
      new LedgerService(foreign, otherOwnerId).submitTransactionCommand(
        correction(row.id),
      ),
    ).rejects.toThrow("missing");
    for (const table of ["events", "audit", "receipts"])
      expect(
        (await foreign.query("select * from ledger." + table)).rowCount,
      ).toBe(0);
    await expect(
      foreign.query(
        "insert into ledger.audit(owner,actor,operation,event,rev,action,cents,affected_month) values(current_user,current_user,$1,$2,2,'edit',2000,'2026-12')",
        [randomUUID(), row.id],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    const fix = correction(row.id);
    await primaryLedger.submitTransactionCommand(fix);
    await primaryLedger.submitTransactionCommand(correction(row.id, 2, 1900));
    await expect(
      primaryLedger.submitTransactionCommand(undo(row.id, fix.key, 3)),
    ).rejects.toThrow("conflict");
    await admin.query("update ledger.owners set closed_months='{2026-12}'");
    await expect(
      primaryLedger.submitTransactionCommand(correction(row.id, 3)),
    ).rejects.toThrow("closed");
    await expect(
      primaryLedger.submitTransactionCommand(purchase()),
    ).rejects.toThrow("closed");
    await stored(admin, 1900, 3);
  });
}, 30000);
test("DIN-1 operation identity permits equal purchases and rejects an empty correction reason", async () => {
  await withIsolatedLedger(async (admin, connect) => {
    const primaryLedger = new LedgerService(connect(), ownerId);
    const k = purchase(),
      first = await primaryLedger.submitTransactionCommand(k);
    expect(
      await primaryLedger.submitTransactionCommand(
        Object.fromEntries(Object.entries(k).reverse()),
      ),
    ).toEqual(first);
    await expect(
      primaryLedger.submitTransactionCommand({
        ...correction(first.id),
        reason: "  ",
      }),
    ).rejects.toThrow("invalid");
    await expect(
      primaryLedger.submitTransactionCommand({
        ...correction(first.id),
        key: k.key,
      }),
    ).rejects.toThrow("conflict");
    await stored(admin, 2000, 1);
    const second = await primaryLedger.submitTransactionCommand({
      ...k,
      key: randomUUID(),
    });
    expect(second.id).not.toBe(first.id);
    expect(await primaryLedger.getLedgerSnapshot()).toMatchObject({
      total: 4000,
      l: 2,
      r: 2,
    });
  });
}, 30000);

test("invalid recovery keys and rejected corrections leave the ledger and receipts unchanged", async () => {
  await withIsolatedLedger(async (_, connect) => {
    const ledger = new LedgerService(connect(), ownerId);
    const original = await ledger.submitTransactionCommand(purchase());
    const before = await ledger.getLedgerSnapshot();
    await expect(
      ledger.confirmOrCancelOperation("invalid-key"),
    ).rejects.toThrow(/^invalid$/);

    // An amount edit needs a reason. A settled purchase cannot post again,
    // and an amount-only correction cannot silently reassign a category.
    for (const fields of [
      { reason: undefined },
      { posted: "2026-12-31" },
      { categoryId: null },
    ]) {
      const rejectedEdit = { ...correction(original.id), ...fields };
      await expect(
        ledger.submitTransactionCommand(rejectedEdit),
      ).rejects.toThrow(/^invalid$/);
      expect(await ledger.getOperationReceipt(rejectedEdit.key)).toBeNull();
    }
    expect(await ledger.getLedgerSnapshot()).toEqual(before);
    expect(await ledger.getOperationReceipt(original.key)).toEqual(original);
  });
}, 30000);

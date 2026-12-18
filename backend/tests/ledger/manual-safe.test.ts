import { latch } from "../support/manual-fixture.js";
import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { LedgerFailureMonitor } from "../../src/ledger/ledger-failure.monitor.js";
import { isolated, principal } from "../support/manual-fixture.js";
const k = {
  action: "add",
  key: randomUUID(),
  date: "2026-12-31",
  category: "Dining",
  currency: "CAD",
  merchant: "SYNTHETIC_PRIVATE_MARKER",
  cents: 2000,
};
test("SAFE-1 strict commands, redaction and bounded grouping", async () => {
  await isolated(async (admin, connect) => {
    const pool = connect();
    const notices: string[] = [];
    const signals = new LedgerFailureMonitor((code) => {
      notices.push(code);
      throw Error(k.merchant);
    });
    const ledger = new LedgerService(pool, principal, { signals });
    for (const patch of [
      { owner: principal },
      { extra: true },
      { date: "26-12-31" },
      { date: "2026-02-29" },
      { cents: 0 },
      { cents: -1 },
      { cents: 0.1 },
      { cents: Number.MAX_SAFE_INTEGER + 1 },
      { currency: "USD" },
      { merchant: "  " },
      { key: "bad" },
    ]) {
      await expect(
        ledger.submitTransactionCommand({ ...k, ...patch }),
      ).rejects.toThrow(/^invalid$/);
    }
    const fill = 16384 - Buffer.byteLength(JSON.stringify({ ...k, pad: "" }));
    await expect(
      ledger.submitTransactionCommand({ ...k, pad: "a".repeat(fill) }),
    ).rejects.toThrow("invalid");
    await expect(
      ledger.submitTransactionCommand({ ...k, pad: "a".repeat(fill + 1) }),
    ).rejects.toThrow("size");
    expect((await ledger.getLedgerSnapshot()).l).toBe(0);
    expect(notices).toEqual(["repeated"]);
    expect(signals.degraded).toBe(true);
    for (let i = 0; i < 1010; i++) signals.record("invalid");
    expect(signals.count).toBe(1000);
    await admin.query("update ledger.owners set suspended=true");
    await expect(ledger.submitTransactionCommand(k)).rejects.toThrow(
      "integrity",
    );
    await expect(ledger.getLedgerSnapshot()).rejects.toThrow("integrity");
    expect(signals.alarm).toBe(true);
    expect(JSON.stringify([notices, signals])).not.toContain(k.merchant);
    await admin.query("update ledger.owners set suspended=false");
    await admin.query("revoke insert on ledger.audit from ledger_writer");
    await expect(ledger.submitTransactionCommand(k)).rejects.toThrow(
      "rolled-back",
    );
    await admin.query("grant insert on ledger.audit to ledger_writer");
    expect((await ledger.getLedgerSnapshot()).l).toBe(0);
    await ledger.submitTransactionCommand(k);
    await expect(
      ledger.submitTransactionCommand({
        ...k,
        key: randomUUID(),
        cents: Number.MAX_SAFE_INTEGER,
      }),
    ).rejects.toThrow("range");
    expect((await ledger.getLedgerSnapshot()).total).toBe(2000);
  });
}, 30000);
test("SAFE-1 elapsed deadline before commit versus uncertain acknowledgement", async () => {
  await isolated(async (_, connect) => {
    const pool = connect();
    let time = 0;
    const now = () => time;
    const delay = async () => {
      time += 5000;
    };
    const a = new LedgerService(pool, principal, { now, beforeCommit: delay });
    await expect(a.submitTransactionCommand(k)).rejects.toThrow("rolled-back");
    const check = new LedgerService(pool, principal);
    expect((await check.getLedgerSnapshot()).total).toBe(0);
    const b = new LedgerService(pool, principal, { now, afterCommit: delay });
    await expect(b.submitTransactionCommand(k)).rejects.toThrow("unknown");
    expect((await check.submitTransactionCommand(k)).rev).toBe(1);
    expect((await check.getLedgerSnapshot()).total).toBe(2000);
    expect(pool.waitingCount).toBe(0);
  });
}, 30000);
test("SAFE-1 bounded admission, lock wait, cleanup and recovery", async () => {
  await isolated(async (admin, connect) => {
    const pool = connect(),
      gate = latch();
    const ledger = new LedgerService(pool, principal, {
      afterVersion: () => gate.promise,
    });
    const views = Array.from({ length: 4 }, () => ledger.getLedgerSnapshot());
    try {
      await expect(ledger.submitTransactionCommand(k)).rejects.toThrow("busy");
    } finally {
      gate.resolve();
    }
    await Promise.all(views);
    await admin.query("begin");
    await admin.query("select * from ledger.owners for update");
    try {
      await expect(ledger.submitTransactionCommand(k)).rejects.toThrow(
        "retryable",
      );
    } finally {
      await admin.query("rollback");
    }
    expect((await ledger.getLedgerSnapshot()).l).toBe(0);
    await ledger.submitTransactionCommand(k);
    expect((await ledger.getLedgerSnapshot()).total).toBe(2000);
    expect(pool.waitingCount).toBe(0);
  });
}, 30000);
test("SAFE-1 direct deadline interrupts pending work and releases the connection", async () => {
  await isolated(async (_, connect) => {
    const pool = connect();
    const pause = latch();
    const blocked = new LedgerService(pool, principal, {
      beforeCommit: () => pause.promise,
    });
    try {
      await expect(blocked.submitTransactionCommand(k)).rejects.toThrow(
        "rolled-back",
      );
      expect(pool.totalCount).toBe(0);
    } finally {
      pause.resolve();
    }
    const next = new LedgerService(pool, principal);
    expect((await next.getLedgerSnapshot()).l).toBe(0);
    expect((await next.submitTransactionCommand(k)).l).toBe(1);
  });
}, 30000);
test("SAFE-1 checkout timeout leaves committed state unchanged", async () => {
  await isolated(async (_, connect) => {
    const pool = connect();
    const clients = await Promise.all(
      Array.from({ length: 4 }, () => pool.connect()),
    );
    const service = new LedgerService(pool, principal);
    try {
      await expect(service.submitTransactionCommand(k)).rejects.toThrow(
        "unavailable",
      );
    } finally {
      clients.forEach((c) => c.release());
    }
    expect((await service.getLedgerSnapshot()).l).toBe(0);
  });
}, 30000);
test("SAFE-1 bounded fixed-code groups do not lose the reserved alarm", () => {
  const notices: string[] = [];
  const log = new LedgerFailureMonitor((s) => {
    notices.push(s);
  });
  for (let i = 0; i < 1010; i++) log.record("denied", "write", i);
  log.record("integrity", "read", 61000);
  log.record("integrity", "write", 62000);
  for (let i = 0; i < 5; i++) log.record("denied", "write", 63000 + i);
  expect(notices).toEqual(["repeated", "integrity"]);
  expect(log.alarm).toBe(true);
  expect(log.count).toBe(1000);
  for (let i = 0; i < 5; i++) log.record("denied", "write", 86400000 + i);
  expect(log.count).toBe(5);
  expect(notices.at(-1)).toBe("repeated");
});
test("SAFE-1 distinct diagnostic IDs group safely without losing failure handling", async () => {
  const ids = new Set<string>();
  const log = new LedgerFailureMonitor((_, event) => {
    ids.add(event.requestId);
    expect(event.route).toBe("write");
  });
  for (let i = 0; i < 5; i++) log.record("denied", "write", 100 + i);
  expect(log.recent).toHaveLength(5);
  expect(new Set(log.recent.map((e) => e.requestId)).size).toEqual(5);
  expect(ids.size).toEqual(1);
  expect(Object.keys(log.recent[0]!).sort()).toEqual([
    "at",
    "code",
    "requestId",
    "route",
  ]);
  for (let i = 0; i < 100; i++) log.record("invalid", "write", i + 300);
  expect(log.recent.length).toBeLessThanOrEqual(32);
});
test("SAFE-1 asynchronous diagnostics never propagate internal details", async () => {
  const log = new LedgerFailureMonitor(async () => {
    throw Error(k.merchant);
  });
  log.record(k.merchant);
  log.record("integrity");
  await Promise.resolve();
  expect(log.alarm).toBe(true);
  expect(log.degraded).toBe(true);
  expect(JSON.stringify(log)).not.toContain(k.merchant);
});

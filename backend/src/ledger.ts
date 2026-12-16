import { claim } from "./operations.js";
import { savePlan } from "./plans.js";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  command,
  type Receipt,
  type View,
} from "../../shared/contracts/manual.js";
import { checkSchema } from "./schema.js";
import { z } from "zod";
import { post, snapshot, state, Refusal } from "./posting.js";

type Signal = {
  requestId: string;
  route: "read" | "write";
  at: string;
  code: string;
};
const knownCodes = new Set([
  "denied",
  "invalid",
  "missing",
  "size",
  "integrity",
  "busy",
  "closed",
  "conflict",
  "paired",
  "range",
  "unknown",
  "rolled-back",
  "retryable",
  "unavailable",
]);

/**
 * Flags repeated ledger failures without recording transaction details.
 *
 * @remarks
 * Bounds recent diagnostics and raises the first integrity alarm even when
 * the daily event limit is reached. Failed notifications mark delivery as
 * degraded without changing the outcome of a financial operation.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-14
 */
export class Signals {
  readonly recent: Signal[] = [];
  integrityEvent?: Signal;

  count = 0;
  alarm = false;
  degraded = false;
  private day = -1;
  private groups = new Map<string, { start: number; hits: number }>();
  constructor(
    private readonly notify: (
      code: string,
      event: Signal,
    ) => void | Promise<void> = () => {},
  ) {}
  private emit(code: string, event: Signal) {
    try {
      const delivery = this.notify(code, event);
      if (delivery)
        void delivery.catch(() => {
          this.degraded = true;
        });
    } catch {
      this.degraded = true;
    }
  }
  record(code: string, route: "read" | "write" = "write", time = Date.now()) {
    const day = Math.floor(time / 86400000);
    if (day !== this.day) {
      this.day = day;
      this.count = 0;
      this.recent.length = 0;
      this.groups.clear();
    }
    const saturated = this.count >= 1000;
    this.count = Math.min(1000, this.count + 1);
    try {
      if (saturated && code !== "integrity") return;
      const event = {
        requestId: randomUUID(),
        route,
        at: new Date(time).toISOString(),
        code: knownCodes.has(code) ? code : "unavailable",
      };
      if (!saturated) {
        if (this.recent.length === 32) this.recent.shift();
        this.recent.push(event);
      }
      if (code === "integrity") {
        if (!this.alarm) {
          this.alarm = true;
          this.integrityEvent = event;
          this.emit("integrity", event);
        }
        return;
      }

      const group =
        route +
        (["invalid", "denied", "missing", "size"].includes(code)
          ? "-denial"
          : "-failure");
      const previous = this.groups.get(group);
      const current =
        previous && time - previous.start < 60000
          ? previous
          : { start: time, hits: 0 };
      this.groups.set(group, current);
      current.hits = Math.min(6, current.hits + 1);
      if (current.hits === 5) this.emit("repeated", event);
    } catch {
      this.degraded = true;
    }
  }
}

type Controls = {
  now?: () => number;
  signals?: Signals;
  locked?: () => Promise<void>;
  afterVersion?: () => Promise<void>;
  beforeCommit?: () => Promise<void>;
  afterCommit?: () => Promise<void>;
};
const admitted = new WeakMap<pg.Pool, number>();

/**
 * Coordinates one owner’s ledger operations and recovery after a lost reply.
 *
 * @remarks
 * Trusted startup code supplies the owner and dedicated database pool.
 * A client cannot select either. A receipt lookup observes a saved result,
 * while resolving an uncommitted key can prevent a delayed duplicate write.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-14
 */
export class Ledger {
  readonly signals: Signals;
  private readonly now: () => number;
  constructor(
    private readonly pool: pg.Pool,
    private readonly owner: string,
    private readonly controls: Controls = {},
  ) {
    this.now = controls.now ?? (() => performance.now());
    this.signals = controls.signals ?? new Signals();
  }
  async write(input: unknown): Promise<Receipt> {
    let data;
    try {
      if (Buffer.byteLength(JSON.stringify(input)) > 16384)
        throw new Refusal("size");
      data = command.parse(input);
    } catch (e) {
      const code = e instanceof Refusal ? e.message : "invalid";
      this.signals.record(code);
      throw new Refusal(code);
    }
    return this.run("write", (db) =>
      post(db, this.owner, data, this.controls.locked),
    );
  }
  async receipt(key: string): Promise<Receipt | null> {
    if (!z.uuid().safeParse(key).success) throw new Refusal("invalid");
    return this.run("read", async (db) => {
      await state(db, this.owner, false);
      return (
        (
          await db.query(
            "select result from ledger.receipts where owner=$1 and operation=$2",
            [this.owner, key],
          )
        ).rows[0]?.result ?? null
      );
    });
  }
  async resolve(key: string) {
    if (!z.uuid().safeParse(key).success) throw new Refusal("invalid");
    return this.run("write", async (db) => {
      await state(db, this.owner, true);
      const saved = await db.query(
        "select 1 from ledger.receipts where owner=$1 and operation=$2",
        [this.owner, key],
      );
      if (saved.rowCount) return { committed: true };
      await claim(db, this.owner, key, "cancel");
      await db.query(
        "insert into ledger.cancelled values($1,$2) on conflict do nothing",
        [this.owner, key],
      );
      return { committed: false };
    });
  }
  async plan(input: unknown) {
    return this.run("write", (db) => savePlan(db, this.owner, input));
  }
  async read(): Promise<View> {
    return this.run("read", (db) =>
      snapshot(db, this.owner, this.controls.afterVersion),
    );
  }
  private async run<T>(
    route: "read" | "write",
    work: (db: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    const n = admitted.get(this.pool) ?? 0;
    if (n >= 4) {
      this.signals.record("busy", route);
      throw new Refusal("busy");
    }
    admitted.set(this.pool, n + 1);
    const end = this.now() + 5000;
    try {
      try {
        return await this.attempt(route, work, end);
      } catch (e) {
        if (
          e instanceof Refusal &&
          e.message === "retryable" &&
          this.now() < end
        )
          return await this.attempt(route, work, end);
        throw e;
      }
    } catch (e) {
      const error = e instanceof Refusal ? e : new Refusal("unavailable");
      this.signals.record(error.message, route);
      throw error;
    } finally {
      admitted.set(this.pool, (admitted.get(this.pool) ?? 1) - 1);
    }
  }
  private async attempt<T>(
    route: "read" | "write",
    work: (db: pg.PoolClient) => Promise<T>,
    end: number,
  ) {
    let sent = false,
      expired = false,
      discard = false;
    let client: pg.PoolClient | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = () => new Refusal(sent ? "unknown" : "rolled-back");
    const check = () => {
      if (expired || this.now() >= end) throw deadline();
    };
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => {
          expired = true;
          reject(deadline());
        },
        Math.max(0, end - this.now()),
      );
    });
    const transaction = async () => {
      const db = await this.pool.connect();
      if (expired) {
        db.release(true);
        throw deadline();
      }
      client = db;
      try {
        check();
        await db.query(
          route === "read"
            ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
            : "BEGIN ISOLATION LEVEL READ COMMITTED",
        );
        await db.query(
          "SET LOCAL lock_timeout='500ms'; SET LOCAL statement_timeout='2s'; SET LOCAL DateStyle='ISO, YMD'",
        );
        await checkSchema(db);
        const value = await work(db);
        await this.controls.beforeCommit?.();
        check();
        sent = true;
        await db.query("COMMIT");
        await this.controls.afterCommit?.();
        check();
        return value;
      } catch (e) {
        if (sent) {
          discard = true;
          throw deadline();
        }
        if (!expired) {
          try {
            await db.query("ROLLBACK");
          } catch {
            discard = true;
          }
        }
        if (e instanceof Refusal) throw e;
        const code = (e as { code?: string })?.code;
        throw new Refusal(
          code && ["55P03", "40001", "40P01"].includes(code)
            ? "retryable"
            : "rolled-back",
        );
      }
    };
    try {
      return await Promise.race([transaction(), timeout]);
    } finally {
      clearTimeout(timer!);
      client?.release(expired || discard);
    }
  }
}

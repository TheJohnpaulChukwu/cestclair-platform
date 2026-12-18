import { claimOperation } from "../common/operation-key.repository.js";
import { readOwnerState } from "../access/owner.repository.js";
import { Refusal } from "../common/refusal.error.js";
import { checkSchema } from "../infrastructure/database/schema.migrations.js";
import type pg from "pg";
import { savePlan } from "../plans/plans.service.js";
import {
  command,
  type Receipt,
  type View,
} from "../../../shared/contracts/manual.js";
import { z } from "zod";
import { Signals } from "./ledger.signals.js";
import { post } from "./posting.service.js";
import {
  snapshot,
  readReceipt,
  hasReceipt,
  cancelOperation,
} from "./ledger.repository.js";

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

  /** Bind the trusted owner, connection pool and optional diagnostics for this instance. */
  constructor(
    private readonly pool: pg.Pool,
    private readonly owner: string,
    private readonly controls: Controls = {},
  ) {
    this.now = controls.now ?? (() => performance.now());
    this.signals = controls.signals ?? new Signals();
  }

  /** Validate a bounded manual command before the posting transaction. */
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

  /** Read a saved receipt without preventing a later write. */
  async receipt(key: string): Promise<Receipt | null> {
    if (!z.uuid().safeParse(key).success) throw new Refusal("invalid");
    return this.run("read", async (db) => {
      await readOwnerState(db, this.owner, false);
      return readReceipt(db, this.owner, key);
    });
  }

  /** Under the owner lock, report a committed operation or prevent a delayed write. */
  async resolve(key: string) {
    if (!z.uuid().safeParse(key).success) throw new Refusal("invalid");
    return this.run("write", async (db) => {
      await readOwnerState(db, this.owner, true);
      if (await hasReceipt(db, this.owner, key)) return { committed: true };
      await claimOperation(db, this.owner, key, "cancel");
      await cancelOperation(db, this.owner, key);
      return { committed: false };
    });
  }

  /** Apply a plan through the same write limits and retry policy as manual entries. */
  async plan(input: unknown) {
    return this.run("write", (db) => savePlan(db, this.owner, input));
  }

  /** Read entries and plans from a single repeatable snapshot. */
  async read(): Promise<View> {
    return this.run("read", (db) =>
      snapshot(db, this.owner, this.controls.afterVersion),
    );
  }

  /** Bound pool admission and allow one known transient retry within five seconds. */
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

  /** Roll back pre-commit failures and report uncertain outcomes once commit is sent. */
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

import { claimOperation } from "../common/operation-key.repository.js";
import { readOwnerState } from "../access/owner.repository.js";
import { Refusal } from "../common/refusal.error.js";
import {
  ledgerTransaction,
  type TransactionControls,
} from "../infrastructure/database/ledger-transaction.manager.js";
import { appConfig } from "../config/app.config.js";
import type pg from "pg";
import { savePlan } from "../financial-planning/financial-planning.service.js";
import {
  manualTransactionCommandSchema,
  type TransactionReceipt,
  type LedgerSnapshot,
} from "../../../shared/contracts/manual-transactions.js";
import { z } from "zod";
import { Signals } from "./ledger.signals.js";
import { post } from "./posting.service.js";
import {
  snapshot,
  readReceipt,
  hasReceipt,
  cancelOperation,
} from "./ledger.repository.js";

type Controls = TransactionControls & {
  signals?: Signals;
  locked?: () => Promise<void>;
  afterVersion?: () => Promise<void>;
};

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

  /** Bind the trusted owner, connection pool and optional diagnostics for this instance. */
  constructor(
    private readonly pool: pg.Pool,
    private readonly owner: string,
    private readonly controls: Controls = {},
  ) {
    this.signals = controls.signals ?? new Signals();
  }

  /** Validate a bounded manual command before the posting transaction. */
  async write(input: unknown): Promise<TransactionReceipt> {
    let data;
    try {
      if (Buffer.byteLength(JSON.stringify(input)) > appConfig.requestBodyBytes)
        throw new Refusal("size");
      data = manualTransactionCommandSchema.parse(input);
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
  async receipt(key: string): Promise<TransactionReceipt | null> {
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
  async read(): Promise<LedgerSnapshot> {
    return this.run("read", (db) =>
      snapshot(db, this.owner, this.controls.afterVersion),
    );
  }

  /** Report safe failures without changing a transaction's retry or commit decision. */
  private async run<T>(
    route: "read" | "write",
    work: (db: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await ledgerTransaction(this.pool, route, work, this.controls);
    } catch (cause) {
      const failure =
        cause instanceof Refusal ? cause : new Refusal("unavailable");
      this.signals.record(failure.message, route);
      throw failure;
    }
  }
}

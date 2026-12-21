import { claimOperation } from "../common/operation-key.repository.js";
import { readOwnerState } from "../access/owner.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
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
import { LedgerFailureMonitor } from "./ledger-failure.monitor.js";
import { postTransaction } from "./posting.service.js";
import {
  readLedgerSnapshot,
  readReceipt,
  hasReceipt,
  cancelOperation,
} from "./ledger.repository.js";

type LedgerControls = TransactionControls & {
  signals?: LedgerFailureMonitor;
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
export class LedgerService {
  readonly signals: LedgerFailureMonitor;

  /** Bind the trusted owner, connection pool and optional diagnostics for this instance. */
  constructor(
    private readonly pool: pg.Pool,
    private readonly owner: string,
    private readonly controls: LedgerControls = {},
  ) {
    this.signals = controls.signals ?? new LedgerFailureMonitor();
  }

  /** Validate a bounded manual command before the posting transaction. */
  async submitTransactionCommand(input: unknown): Promise<TransactionReceipt> {
    let transactionCommand;
    try {
      if (Buffer.byteLength(JSON.stringify(input)) > appConfig.requestBodyBytes)
        throw new OperationRejectedError("size");
      transactionCommand = manualTransactionCommandSchema.parse(input);
    } catch (e) {
      const code = e instanceof OperationRejectedError ? e.message : "invalid";
      this.signals.record(code);
      throw new OperationRejectedError(code);
    }
    return this.run("write", (db) =>
      postTransaction(db, this.owner, transactionCommand, this.controls.locked),
    );
  }

  /** Read a saved receipt without preventing a later write. */
  async getOperationReceipt(
    operationKey: string,
  ): Promise<TransactionReceipt | null> {
    if (!z.uuid().safeParse(operationKey).success)
      throw new OperationRejectedError("invalid");
    return this.run("read", async (db) => {
      await readOwnerState(db, this.owner, false);
      return readReceipt(db, this.owner, operationKey);
    });
  }

  /** Under the owner lock, report a committed operation or prevent a delayed write. */
  async confirmOrCancelOperation(operationKey: string) {
    if (!z.uuid().safeParse(operationKey).success)
      throw new OperationRejectedError("invalid");
    return this.run("write", async (db) => {
      await readOwnerState(db, this.owner, true);
      if (await hasReceipt(db, this.owner, operationKey))
        return { committed: true };
      await claimOperation(db, this.owner, operationKey, "cancel");
      await cancelOperation(db, this.owner, operationKey);
      return { committed: false };
    });
  }

  /** Apply a plan through the same write limits and retry policy as manual entries. */
  async applyFinancialPlanChange(input: unknown) {
    return this.run("write", (db) => savePlan(db, this.owner, input));
  }

  /** Read entries and plans from a single repeatable snapshot. */
  async getLedgerSnapshot(): Promise<LedgerSnapshot> {
    return this.run("read", (db) =>
      readLedgerSnapshot(db, this.owner, this.controls.afterVersion),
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
        cause instanceof OperationRejectedError
          ? cause
          : new OperationRejectedError("unavailable");
      this.signals.record(failure.message, route);
      throw failure;
    }
  }
}

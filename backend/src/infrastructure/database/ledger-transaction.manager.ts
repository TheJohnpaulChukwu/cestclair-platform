import type pg from "pg";
import { OperationRejectedError } from "../../common/operation-rejected.error.js";
import { checkSchema } from "./schema.migrations.js";
import { withConnection } from "./connection.manager.js";
import { databaseConfig as config } from "./database.config.js";

export type TransactionControls = {
  now?: () => number;
  beforeCommit?: () => Promise<void>;
  afterCommit?: () => Promise<void>;
};
const activeOperationsByPool = new WeakMap<pg.Pool, number>();

/** Limit concurrent ledger operations per pool. Retry a confirmed transient failure once within the original budget. */
export async function ledgerTransaction<T>(
  pool: pg.Pool,
  route: "read" | "write",
  work: (db: pg.PoolClient) => Promise<T>,
  controls: TransactionControls,
) {
  const activeOperations = activeOperationsByPool.get(pool) ?? 0;
  if (activeOperations >= config.maxConnections)
    throw new OperationRejectedError("busy");
  const now = controls.now ?? (() => performance.now());
  const operationDeadlineMs = now() + config.ledgerDeadlineMs;
  activeOperationsByPool.set(pool, activeOperations + 1);
  try {
    try {
      return await attempt(
        pool,
        controls,
        now,
        route,
        work,
        operationDeadlineMs,
      );
    } catch (error) {
      const isTransientFailure =
        error instanceof OperationRejectedError &&
        error.message === "retryable";
      if (!isTransientFailure || now() >= operationDeadlineMs) throw error;
      return await attempt(
        pool,
        controls,
        now,
        route,
        work,
        operationDeadlineMs,
      );
    }
  } finally {
    activeOperationsByPool.set(
      pool,
      (activeOperationsByPool.get(pool) ?? 1) - 1,
    );
  }
}

/** Roll back pre-commit failures and report uncertain outcomes once commit is sent. */
async function attempt<T>(
  pool: pg.Pool,
  controls: TransactionControls,
  now: () => number,
  route: "read" | "write",
  work: (db: pg.PoolClient) => Promise<T>,
  operationDeadlineMs: number,
) {
  let sent = false;
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = () =>
    new OperationRejectedError(sent ? "unknown" : "rolled-back");
  const check = () => {
    if (signal.aborted || now() >= operationDeadlineMs) throw deadline();
  };
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => {
        controller.abort(deadline());
        reject(deadline());
      },
      Math.max(0, operationDeadlineMs - now()),
    );
  });
  const operation = withConnection(
    pool,
    async (db, discard) => {
      try {
        check();
        await db.query(
          route === "read"
            ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
            : "BEGIN ISOLATION LEVEL READ COMMITTED",
        );
        await db.query(
          `SET LOCAL lock_timeout='${config.ledgerLockMs}ms'; SET LOCAL statement_timeout='${config.ledgerStatementMs}ms'; SET LOCAL DateStyle='ISO, YMD'`,
        );
        await checkSchema(db);
        const value = await work(db);
        await controls.beforeCommit?.();
        check();
        sent = true;
        await db.query("COMMIT");
        await controls.afterCommit?.();
        check();
        return value;
      } catch (e) {
        if (sent) {
          discard();
          throw deadline();
        }
        if (!signal.aborted) {
          try {
            await db.query("ROLLBACK");
          } catch {
            discard();
          }
        }
        if (e instanceof OperationRejectedError) throw e;
        const code = e instanceof Error && "code" in e ? e.code : undefined;
        throw new OperationRejectedError(
          typeof code === "string" && ["55P03", "40001", "40P01"].includes(code)
            ? "retryable"
            : "rolled-back",
        );
      }
    },
    signal,
  );
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}

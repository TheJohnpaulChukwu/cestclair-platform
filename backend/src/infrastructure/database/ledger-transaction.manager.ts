import type pg from "pg";
import { Refusal } from "../../common/refusal.error.js";
import { checkSchema } from "./schema.migrations.js";
import { withConnection } from "./connection.manager.js";
import { databaseConfig as config } from "./database.config.js";

export type TransactionControls = {
  now?: () => number;
  beforeCommit?: () => Promise<void>;
  afterCommit?: () => Promise<void>;
};
const admitted = new WeakMap<pg.Pool, number>();

/** Limit concurrent ledger operations per pool. Retry a confirmed transient failure once within the original budget. */
export async function ledgerTransaction<T>(
  pool: pg.Pool,
  route: "read" | "write",
  work: (db: pg.PoolClient) => Promise<T>,
  controls: TransactionControls,
) {
  const active = admitted.get(pool) ?? 0;
  if (active >= config.maxConnections) throw new Refusal("busy");
  const now = controls.now ?? (() => performance.now());
  const end = now() + config.ledgerDeadlineMs;
  admitted.set(pool, active + 1);
  try {
    try {
      return await attempt(pool, controls, now, route, work, end);
    } catch (error) {
      const transient =
        error instanceof Refusal && error.message === "retryable";
      if (!transient || now() >= end) throw error;
      return await attempt(pool, controls, now, route, work, end);
    }
  } finally {
    admitted.set(pool, (admitted.get(pool) ?? 1) - 1);
  }
}

/** Roll back pre-commit failures and report uncertain outcomes once commit is sent. */
async function attempt<T>(
  pool: pg.Pool,
  controls: TransactionControls,
  now: () => number,
  route: "read" | "write",
  work: (db: pg.PoolClient) => Promise<T>,
  end: number,
) {
  let sent = false;
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = () => new Refusal(sent ? "unknown" : "rolled-back");
  const check = () => {
    if (signal.aborted || now() >= end) throw deadline();
  };
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => {
        controller.abort(deadline());
        reject(deadline());
      },
      Math.max(0, end - now()),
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
        if (e instanceof Refusal) throw e;
        const code = e instanceof Error && "code" in e ? e.code : undefined;
        throw new Refusal(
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

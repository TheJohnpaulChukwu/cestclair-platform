import pg from "pg";
import { databaseConfig as config } from "./database.config.js";

/** Create one bounded pool for a trusted identity. Only its creator may shut it down. */
export function createPool(
  target: Pick<
    pg.PoolConfig,
    "host" | "port" | "user" | "database" | "ssl" | "password"
  >,
) {
  const pool = new pg.Pool({
    ...target,
    max: config.maxConnections,
    connectionTimeoutMillis: config.checkoutMs,
    idleTimeoutMillis: config.idleMs,
    statement_timeout: config.statementMs,
  });
  pool.on("error", () => {
    console.error("Idle database connection lost");
  });
  return pool;
}

/** Drain borrowed clients before shutdown, including pools already closed by a rehearsal. */
export async function closePool(pool: pg.Pool) {
  if (!pool.ended) await pool.end();
}

/** Guarantee a single release, including a checkout that completes after the caller times out.
 * Aborting destroys an active connection so late work cannot reuse it. */
export async function withConnection<T>(
  pool: pg.Pool,
  work: (db: pg.PoolClient, discard: () => void) => Promise<T>,
  signal?: AbortSignal,
) {
  const db = await pool.connect();
  let discarded = false;
  const discard = () => {
    if (discarded) return;
    discarded = true;
    db.release(true);
  };
  if (signal?.aborted) {
    discard();
    throw signal.reason;
  }
  signal?.addEventListener("abort", discard, { once: true });
  try {
    return await work(db, discard);
  } finally {
    signal?.removeEventListener("abort", discard);
    if (!discarded) db.release();
  }
}

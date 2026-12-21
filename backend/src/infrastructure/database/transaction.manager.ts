import type pg from "pg";
import { withConnection } from "./connection.manager.js";
import { databaseConfig } from "./database.config.js";

/** Keep upload and queue transactions bounded. Never reuse an uncertain connection. */
export function transaction<T>(
  pool: pg.Pool,
  run: (client: pg.PoolClient) => Promise<T>,
) {
  return withConnection(pool, async (db, discard) => {
    let committing = false;
    try {
      await db.query("begin");
      await db.query(
        `set local transaction_timeout='${databaseConfig.transactionMs}ms'; set local statement_timeout='${databaseConfig.statementMs}ms'`,
      );
      const result = await run(db);
      committing = true;
      await db.query("commit");
      return result;
    } catch (error) {
      if (committing) discard();
      else {
        try {
          await db.query("rollback");
        } catch {
          discard();
        }
      }
      throw error;
    }
  });
}

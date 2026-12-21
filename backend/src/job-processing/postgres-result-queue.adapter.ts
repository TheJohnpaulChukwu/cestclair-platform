import type pg from "pg";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { nextReply, settleReply } from "./job.repository.js";
import type { ResultQueue } from "./job-queue.port.js";

/** Hold the owner's reply lock through validation and commit the outcome before returning. */
export function postgresResultQueue(pool: pg.Pool): ResultQueue {
  return {
    consume(decide) {
      return transaction(pool, async (db) => {
        const item = await nextReply(db);
        if (!item) return null;
        const decision = decide(item.reply, {
          job: item.job.replaceAll("-", ""),
          source: item.source,
          attempt: item.attempt,
        });
        return settleReply(db, item.job, decision);
      });
    },
  };
}

import type pg from "pg";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { parseFrame } from "../extraction/extraction.codec.js";
import { nextReply, settleReply } from "./job.repository.js";

/** Publish one validated frame for this owner. The committed row is both
 * the inbox and the durable publication, so a lost acknowledgement is safe.
 * A null result means no unlocked work. No financial records are written. */
export function consumeNext(pool: pg.Pool) {
  return transaction(pool, async (db) => {
    const item = await nextReply(db);
    if (!item) return null;
    let status: "published" | "quarantined" = "published";
    try {
      parseFrame(
        item.reply,
        {
          job: item.job.replaceAll("-", ""),
          source: item.source,
          attempt: item.attempt,
        },
        "reply",
      );
    } catch {
      status = "quarantined";
    }
    return settleReply(db, item.job, status);
  });
}

import type pg from "pg";
import { z } from "zod";
import { parseFrame } from "../extraction.js";
import { transaction } from "./repository.js";

const identifier = z.uuid().transform((id) => id.replaceAll("-", ""));
const delivery = z.object({
  job: z.uuid(),
  source: identifier,
  attempt: identifier,
  reply: z.instanceof(Buffer),
});

/** Cancel unpublished work under the same row lock as completion and publication.
 * The authenticated database role supplies owner scope through RLS. */
export async function cancelDelivery(pool: pg.Pool, job: string) {
  const result = await pool.query(
    "update ledger.import_jobs set status='cancelled' where job=$1 and status in ('queued','leased','ready')",
    [job],
  );
  return result.rowCount === 1;
}

/** Publish one validated frame for this owner. The committed row is both
 * the inbox and the durable publication, so a lost acknowledgement is safe.
 * A null result means no unlocked work. No financial records are written. */
export function consumeNext(pool: pg.Pool) {
  return transaction(pool, async (db) => {
    const { rows } =
      await db.query(`select job,slot as source,attempt,reply from ledger.import_jobs
 where status='ready' order by received,job limit 1 for update skip locked`);
    if (!rows.length) return null;
    const item = delivery.parse(rows[0]);
    let status = "published";
    try {
      parseFrame(
        item.reply,
        {
          job: identifier.parse(item.job),
          source: item.source,
          attempt: item.attempt,
        },
        "reply",
      );
    } catch {
      status = "quarantined";
    }
    // Check expiry after validation, even if this reply sat offline for days.
    const saved = await db.query(
      `update ledger.import_jobs j set status=case
 when b.expires<=floor(extract(epoch from clock_timestamp())*1000) then 'failed' else $2 end
 from ledger.import_batches b where j.job=$1 and j.owner=b.owner and j.batch=b.id
 returning j.job,j.status`,
      [item.job, status],
    );
    return z
      .object({
        job: z.uuid(),
        status: z.enum(["published", "quarantined", "failed"]),
      })
      .parse(saved.rows[0]);
  });
}

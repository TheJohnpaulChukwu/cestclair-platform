import type pg from "pg";
import { z } from "zod";
const deliveryIdSchema = z.uuid().transform((id) => id.replaceAll("-", ""));
const pendingReplySchema = z.object({
  job: z.uuid(),
  source: deliveryIdSchema,
  attempt: deliveryIdSchema,
  reply: z.instanceof(Buffer),
});

/** Cancel unpublished work under the same row lock as completion and publication.
 * The authenticated database role supplies owner scope through RLS. */
export async function cancelDelivery(pool: pg.Pool, jobId: string) {
  const result = await pool.query(
    "update ledger.import_jobs set status='cancelled' where job=$1 and status in ('queued','leased','ready')",
    [jobId],
  );
  return result.rowCount === 1;
}

/** Lock a single pending reply without delaying other consumers. */
export async function nextReply(db: pg.PoolClient) {
  const { rows } =
    await db.query(`select job,slot as source,attempt,reply from ledger.import_jobs
 where status='ready' order by received,job limit 1 for update skip locked`);
  if (!rows.length) return null;
  return pendingReplySchema.parse(rows[0]);
}

/** Check expiry at the durable transition after the consumer validates the reply. */
export async function settleReply(
  db: pg.PoolClient,
  jobId: string,
  status: "published" | "quarantined",
) {
  const saved = await db.query(
    `update ledger.import_jobs j set status=case
 when b.expires<=floor(extract(epoch from clock_timestamp())*1000) then 'failed' else $2 end
 from ledger.import_batches b where j.job=$1 and j.owner=b.owner and j.batch=b.id
 returning j.job,j.status`,
    [jobId, status],
  );
  return z
    .object({
      job: z.uuid(),
      status: z.enum(["published", "quarantined", "failed"]),
    })
    .parse(saved.rows[0]);
}

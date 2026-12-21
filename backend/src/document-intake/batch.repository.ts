import type pg from "pg";
import { z } from "zod";
import { uploadManifestSchema, type Manifest } from "./batch.contract.js";

const batchRowSchema = z.object({
  id: z.uuid(),
  manifest: uploadManifestSchema,
  expires: z.coerce.number().int(),
  jobs: z
    .array(
      z.object({
        slot: z.uuid(),
        status: z.enum([
          "queued",
          "leased",
          "ready",
          "published",
          "failed",
          "quarantined",
          "cancelled",
        ]),
        failure: z.string().nullable(),
      }),
    )
    .default([]),
  cancelled: z.boolean().default(false),
  changes: z.int().default(0),
});
const batchProgressQuery = `select b.id,b.manifest,b.expires,b.cancelled,b.changes,
 array(select json_build_object('slot',j.slot,'status',j.status,'failure',j.failure_code)
 from ledger.import_jobs j where j.owner=b.owner and j.batch=b.id) as jobs
 from ledger.import_batches b where b.owner=$1`;

/** Read the original acknowledgement without adding later progress. */
export async function reservationByKey(
  db: pg.PoolClient,
  owner: string,
  key: string,
) {
  const { rows } = await db.query(
    "select id,coalesce(original_manifest,manifest) manifest,expires from ledger.import_batches where owner=$1 and operation=$2",
    [owner, key],
  );
  return rows.length ? batchRowSchema.parse(rows[0]) : null;
}

/** Count all unexpired reservations while holding the owner lock. */
export async function usageAt(db: pg.PoolClient, owner: string, now: number) {
  const used = await db.query(
    "select coalesce(sum(reserved),0) as bytes,count(*) as batches from ledger.import_batches where owner=$1 and expires>$2",
    [owner, now],
  );
  return z
    .object({
      bytes: z.coerce.number().int().nonnegative(),
      batches: z.coerce.number().int().nonnegative(),
    })
    .parse(used.rows[0]);
}

/** Persist the ordered slots and their fixed retention cutoff. */
export async function insertBatch(
  db: pg.PoolClient,
  owner: string,
  input: Manifest,
  bytes: number,
  now: number,
  expires: number,
) {
  const created = await db.query(
    `insert into ledger.import_batches(owner,operation,manifest,reserved,created,expires)
 values ($1,$2,$3,$4,$5,$6) returning id,manifest,expires`,
    [owner, input.key, input, bytes, now, expires],
  );
  return batchRowSchema.parse(created.rows[0]);
}

/** Read bounded progress for the authenticated owner. */
export async function recentBatches(pool: pg.Pool, owner: string) {
  const { rows } = await pool.query(
    batchProgressQuery + " order by b.created desc,b.id limit 128",
    [owner],
  );
  return rows.map((row) => batchRowSchema.parse(row));
}

/** Use the caller's transaction during transfer, or a single pool read when polling. */
export async function findBatch(
  db: pg.Pool | pg.PoolClient,
  owner: string,
  batchId: string,
) {
  const { rows } = await db.query(batchProgressQuery + " and b.id=$2", [
    owner,
    batchId,
  ]);
  return rows.length ? batchRowSchema.parse(rows[0]) : null;
}
export type BatchRow = z.infer<typeof batchRowSchema>;

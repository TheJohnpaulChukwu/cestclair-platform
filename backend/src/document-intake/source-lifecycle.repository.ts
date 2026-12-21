import type pg from "pg";
import { z } from "zod";
import { appConfig } from "../config/app.config.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";

const receipt = z.object({
  storage_key: z.string().regex(/^[0-9a-f]{32}$/),
  bytes: z.int().positive().max(appConfig.upload.maxFileBytes),
  fingerprint: z.string().length(64),
  expires: z.coerce.number().int(),
  disposed: z.boolean(),
});

/** Only a published source in the authenticated batch is eligible for review. */
export async function reviewReceipt(
  db: pg.PoolClient,
  owner: string,
  batch: string,
  slot: string,
) {
  const { rows } = await db.query(
    `select j.storage_key,j.bytes,j.fingerprint,b.expires,d.slot is not null as disposed
 from ledger.import_jobs j join ledger.import_batches b on b.owner=j.owner and b.id=j.batch
 left join ledger.source_disposals d on d.owner=j.owner and d.slot=j.slot
 where j.owner=$1 and j.batch=$2 and j.slot=$3 and j.status='published'`,
    [owner, batch, slot],
  );
  if (!rows.length) throw new OperationRejectedError("missing");
  return receipt.parse(rows[0]);
}

/** A second closure has exactly the same effect, even if the first reply was lost. */
export async function withdrawSource(
  db: pg.PoolClient,
  owner: string,
  slot: string,
) {
  await db.query(
    "insert into ledger.source_disposals(owner,slot) values($1,$2) on conflict do nothing",
    [owner, slot],
  );
}

/** Revoke expired or lost sources and invalidate active leases before unlinking. */
export async function retainedKeys(
  db: pg.PoolClient,
  owner: string,
  complete: string[],
  now: number,
) {
  await db.query(
    `insert into ledger.source_disposals(owner,slot)
 select j.owner,j.slot from ledger.import_jobs j join ledger.import_batches b on b.owner=j.owner and b.id=j.batch
 where j.owner=$1 and (b.expires<=$2 or not(j.storage_key=any($3::text[]))
 or j.status in ('cancelled','failed','quarantined')) on conflict do nothing`,
    [owner, now, complete],
  );
  await db.query(
    `update ledger.import_jobs j set status='failed'
 from ledger.source_disposals d where j.owner=$1 and j.owner=d.owner and j.slot=d.slot
 and j.status in ('queued','leased','ready')`,
    [owner],
  );
  const { rows } = await db.query(
    `select storage_key from ledger.import_jobs j
 where j.owner=$1 and not exists(select 1 from ledger.source_disposals d where d.owner=j.owner and d.slot=j.slot)`,
    [owner],
  );
  return new Set(rows.map((row) => z.string().parse(row.storage_key)));
}

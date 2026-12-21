import type pg from "pg";
import type { Manifest } from "./batch.contract.js";

/** Bind a replay to the batch, target slot, replacement metadata and revision. */
export async function previousAction(
  db: pg.PoolClient,
  owner: string,
  batch: string,
  key: string,
  intent: object,
) {
  const { rows } = await db.query(
    "select batch=$3 and intent=$4 as matches from ledger.batch_actions where owner=$1 and operation=$2",
    [owner, key, batch, intent],
  );
  return rows.length ? rows[0].matches === true : undefined;
}

/** Lock unfinished jobs before checking the revision against concurrent publication. */
export async function lockUnfinishedJobs(
  db: pg.PoolClient,
  owner: string,
  batch: string,
) {
  await db.query(
    "select job from ledger.import_jobs where owner=$1 and batch=$2 and status in ('queued','leased','ready') order by job for update",
    [owner, batch],
  );
}

/** Change only the active reservation, preserving the original response and expiry. */
export async function replaceReservation(
  db: pg.PoolClient,
  owner: string,
  batch: string,
  manifest: Manifest,
  bytes: number,
) {
  await db.query(
    `update ledger.import_batches set original_manifest=coalesce(original_manifest,manifest),manifest=$3,reserved=$4,changes=changes+1 where owner=$1 and id=$2`,
    [owner, batch, manifest, bytes],
  );
}

/** Block missing slots and invalidate outstanding attempts, keeping settled drafts. */
export async function cancelUnfinished(
  db: pg.PoolClient,
  owner: string,
  batch: string,
) {
  await db.query(
    "update ledger.import_jobs set status='cancelled' where owner=$1 and batch=$2 and status in ('queued','leased','ready')",
    [owner, batch],
  );
  await db.query(
    "update ledger.import_batches set cancelled=true,changes=changes+1 where owner=$1 and id=$2",
    [owner, batch],
  );
}

/** Record the action atomically with the resulting reservation. */
export async function recordAction(
  db: pg.PoolClient,
  owner: string,
  batch: string,
  key: string,
  intent: object,
) {
  await db.query(
    "insert into ledger.batch_actions(owner,operation,batch,intent) values($1,$2,$3,$4)",
    [owner, key, batch, intent],
  );
}

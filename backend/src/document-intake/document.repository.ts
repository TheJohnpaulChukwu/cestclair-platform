import { appConfig } from "../config/app.config.js";
import type pg from "pg";
import { z } from "zod";
import { OperationRejectedError } from "../common/operation-rejected.error.js";

const uploadReceiptSchema = z.object({
  batch: z.uuid(),
  slot: z.uuid(),
  job: z.uuid(),
  received: z.coerce.number().int(),
});

/** Exclude transfers for this owner while recovering storage. */
export async function lockStorage(db: pg.PoolClient, owner: string) {
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
    owner,
  ]);
}

/** Return only registered keys from this owner's namespace. */
export async function registeredKeys(db: pg.PoolClient, owner: string) {
  return new Set(
    (
      await db.query(
        "select storage_key from ledger.import_jobs where owner=$1",
        [owner],
      )
    ).rows.map((row) => z.string().parse(row.storage_key)),
  );
}

/** Reserve an owner transfer lane without locking any financial rows during I/O. */
export async function acquireTransferLane(db: pg.PoolClient, owner: string) {
  await db.query(
    "select pg_advisory_xact_lock_shared(hashtextextended($1,0))",
    [owner],
  );
  for (
    let laneNumber = 1;
    laneNumber <= appConfig.upload.maxTransfersPerOwner;
    laneNumber++
  ) {
    const lock = await db.query(
      "select pg_try_advisory_xact_lock(hashtextextended($1,$2)) as acquired",
      [owner, laneNumber],
    );
    if (lock.rows[0].acquired === true) return;
  }
  throw new OperationRejectedError("busy");
}

/** Insert a receipt and queued job atomically. A slot conflict requires replay verification. */
export async function recordDocument(
  db: pg.PoolClient,
  owner: string,
  batchId: string,
  slotId: string,
  storageKey: string,
  staged: { digest: string; size: number },
  now: number,
) {
  const saved = await db.query(
    `insert into ledger.import_jobs(owner,batch,slot,storage_key,fingerprint,bytes,received)
 values($1,$2,$3,$4,$5,$6,$7) on conflict(owner,slot) do nothing returning batch,slot,job,received`,
    [owner, batchId, slotId, storageKey, staged.digest, staged.size, now],
  );
  return saved.rowCount ? uploadReceiptSchema.parse(saved.rows[0]) : null;
}

/** A replay must match the original owner, batch, slot and content digest. */
export async function matchingReceipt(
  db: pg.PoolClient,
  owner: string,
  batchId: string,
  slotId: string,
  digest: string,
) {
  const prior = await db.query(
    "select batch,slot,job,received from ledger.import_jobs where owner=$1 and batch=$2 and slot=$3 and fingerprint=$4",
    [owner, batchId, slotId, digest],
  );
  if (!prior.rowCount) throw new OperationRejectedError("conflict");
  return uploadReceiptSchema.parse(prior.rows[0]);
}

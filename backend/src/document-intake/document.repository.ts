import { appConfig } from "../config/app.config.js";
import type pg from "pg";
import { z } from "zod";
import { Refusal } from "../common/refusal.error.js";

const receipt = z.object({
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
  for (let n = 1; n <= appConfig.upload.maxTransfersPerOwner; n++) {
    const lock = await db.query(
      "select pg_try_advisory_xact_lock(hashtextextended($1,$2)) as acquired",
      [owner, n],
    );
    if (lock.rows[0].acquired === true) return;
  }
  throw new Refusal("busy");
}

/** Insert a receipt and queued job atomically. A slot conflict requires replay verification. */
export async function recordDocument(
  db: pg.PoolClient,
  owner: string,
  id: string,
  slot: string,
  key: string,
  staged: { digest: string; size: number },
  now: number,
) {
  const saved = await db.query(
    `insert into ledger.import_jobs(owner,batch,slot,storage_key,fingerprint,bytes,received)
 values($1,$2,$3,$4,$5,$6,$7) on conflict(owner,slot) do nothing returning batch,slot,job,received`,
    [owner, id, slot, key, staged.digest, staged.size, now],
  );
  return saved.rowCount ? receipt.parse(saved.rows[0]) : null;
}

/** A replay must match the original owner, batch, slot and content digest. */
export async function matchingReceipt(
  db: pg.PoolClient,
  owner: string,
  id: string,
  slot: string,
  digest: string,
) {
  const prior = await db.query(
    "select batch,slot,job,received from ledger.import_jobs where owner=$1 and batch=$2 and slot=$3 and fingerprint=$4",
    [owner, id, slot, digest],
  );
  if (!prior.rowCount) throw new Refusal("conflict");
  return receipt.parse(prior.rows[0]);
}

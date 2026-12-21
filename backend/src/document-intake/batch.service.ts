import { appConfig } from "../config/app.config.js";
import type pg from "pg";
import type { OwnerContext } from "../access/session.service.js";
import { readOwnerState } from "../access/owner.repository.js";
import { claimOperation } from "../common/operation-key.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { originalExpiresAt } from "../extraction/retention.policy.js";
import { calculateReservationBytes, type Manifest } from "./batch.contract.js";
import {
  type BatchRow,
  reservationByKey,
  usageAt,
  insertBatch,
  findBatch,
  recentBatches,
} from "./batch.repository.js";

/** Return only owner-visible identifiers, progress and metadata. Never expose storage keys. */
function buildBatchProgress(row: BatchRow, now: number) {
  const { id, manifest: input, jobs, expires, cancelled } = row;
  const slots = input.slots.map((item) => {
    const job = jobs.find((j) => j.slot === item.key);
    const status = job?.status ?? (cancelled ? "cancelled" : "missing");
    return { ...item, received: !!job, status, failure: job?.failure ?? null };
  });
  const received = slots.filter((slot) => slot.received).length;
  // Every replacement or cancellation advances the revision even if a receipt disappears.
  const settled = jobs.filter((slot) =>
    ["published", "failed", "quarantined", "cancelled"].includes(slot.status),
  ).length;
  const revision = row.changes + jobs.length + settled;
  return {
    id,
    key: input.key,
    slots,
    expected: slots.length,
    received,
    revision,
    expires,
    cancelled,
    safeToClose: !cancelled && now < expires && received === slots.length,
  };
}

/** Reserve ordered operations under the same owner lock used by manual writes. */
export function reserveUploadBatch(
  ownerContext: OwnerContext,
  input: Manifest,
) {
  const reservedBytes = calculateReservationBytes(input);
  return transaction(ownerContext.pool, async (db) => {
    await readOwnerState(db, ownerContext.owner, true);
    const now = (ownerContext.clock ?? Date.now)();
    // Replay the original reservation. Only GET reports live progress.
    const prior = await reservationByKey(db, ownerContext.owner, input.key);
    if (prior) {
      if (JSON.stringify(prior.manifest) !== JSON.stringify(input))
        throw new OperationRejectedError("conflict");
      return buildBatchProgress(prior, now);
    }
    const usage = await usageAt(db, ownerContext.owner, now);
    // Replacing a slot changes the reservation in place without extending expiry.
    if (
      usage.bytes + reservedBytes > appConfig.upload.maxReservedBytesPerOwner ||
      usage.batches >= appConfig.upload.maxBatchesPerOwner
    )
      throw new OperationRejectedError("size");
    await claimOperation(db, ownerContext.owner, input.key, "batch");
    for (const item of input.slots)
      await claimOperation(db, ownerContext.owner, item.key, "document");
    const created = await insertBatch(
      db,
      ownerContext.owner,
      input,
      reservedBytes,
      now,
      originalExpiresAt(now),
    );
    return buildBatchProgress(created, now);
  });
}

/** Poll recent batches without extending the session. */
export async function listRecentUploadBatches(ownerContext: OwnerContext) {
  const rows = await recentBatches(ownerContext.pool, ownerContext.owner);
  const now = (ownerContext.clock ?? Date.now)();
  return rows.map((row) => buildBatchProgress(row, now));
}

/** Owner lookup also works for expired manifests that no longer accept uploads. */
export async function getUploadBatch(
  ownerContext: OwnerContext,
  batchId: string,
  db: pg.Pool | pg.PoolClient = ownerContext.pool,
) {
  const row = await findBatch(db, ownerContext.owner, batchId);
  if (!row) throw new OperationRejectedError("missing");
  return buildBatchProgress(row, (ownerContext.clock ?? Date.now)());
}

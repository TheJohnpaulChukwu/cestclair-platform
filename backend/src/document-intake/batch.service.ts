import { appConfig } from "../config/app.config.js";
import type pg from "pg";
import type { Access } from "../access/session.service.js";
import { readOwnerState } from "../access/owner.repository.js";
import { claimOperation } from "../common/operation-key.repository.js";
import { Refusal } from "../common/refusal.error.js";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { originalExpiresAt } from "../extraction/retention.policy.js";
import { reservation, type Manifest } from "./batch.contract.js";
import {
  type BatchRow,
  reservationByKey,
  usageAt,
  insertBatch,
  findBatch,
  recentBatches,
} from "./batch.repository.js";

/** Return only owner-visible identifiers, progress and metadata. Never expose storage keys. */
function progress(row: BatchRow, now: number) {
  const { id, manifest: input, received, expires } = row;
  const slots = input.slots.map((item) => ({
    ...item,
    received: received.includes(item.key),
  }));
  return {
    id,
    key: input.key,
    slots,
    expected: slots.length,
    received: received.length,
    revision: received.length,
    expires,
    safeToClose: now < expires && received.length === slots.length,
  };
}

/** Reserve ordered operations under the same owner lock used by manual writes. */
export function reserve(ctx: Access, input: Manifest) {
  const bytes = reservation(input);
  return transaction(ctx.pool, async (db) => {
    await readOwnerState(db, ctx.owner, true);
    const now = (ctx.clock ?? Date.now)();
    // Replay the original reservation. Only GET reports live progress.
    const prior = await reservationByKey(db, ctx.owner, input.key);
    if (prior) {
      if (JSON.stringify(prior.manifest) !== JSON.stringify(input))
        throw new Refusal("conflict");
      return progress(prior, now);
    }
    const usage = await usageAt(db, ctx.owner, now);
    // Until the queue has a completion lifecycle, each unexpired batch reserves capacity.
    if (
      usage.bytes + bytes > appConfig.upload.maxReservedBytesPerOwner ||
      usage.batches >= appConfig.upload.maxBatchesPerOwner
    )
      throw new Refusal("size");
    await claimOperation(db, ctx.owner, input.key, "batch");
    for (const item of input.slots)
      await claimOperation(db, ctx.owner, item.key, "document");
    const created = await insertBatch(
      db,
      ctx.owner,
      input,
      bytes,
      now,
      originalExpiresAt(now),
    );
    return progress(created, now);
  });
}

/** Poll recent batches without extending the session. */
export async function recent(ctx: Access) {
  const rows = await recentBatches(ctx.pool, ctx.owner);
  const now = (ctx.clock ?? Date.now)();
  return rows.map((row) => progress(row, now));
}

/** Owner lookup also works for expired manifests that no longer accept uploads. */
export async function lookup(
  ctx: Access,
  id: string,
  db: pg.Pool | pg.PoolClient = ctx.pool,
) {
  const row = await findBatch(db, ctx.owner, id);
  if (!row) throw new Refusal("missing");
  return progress(row, (ctx.clock ?? Date.now)());
}

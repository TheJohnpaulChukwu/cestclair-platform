import { appConfig } from "../config/app.config.js";
import type { OwnerContext } from "../access/session.service.js";
import { confirmSession } from "../access/session.repository.js";
import { readOwnerState } from "../access/owner.repository.js";
import { claimOperation } from "../common/operation-key.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { lockStorage } from "./document.repository.js";
import { getUploadBatch } from "./batch.service.js";
import {
  calculateReservationBytes,
  uploadSlotSchema,
  type Slot,
} from "./batch.contract.js";
import { usageAt } from "./batch.repository.js";
import {
  previousAction,
  lockUnfinishedJobs,
  replaceReservation,
  cancelUnfinished,
  recordAction,
} from "./batch-action.repository.js";

type Action = { key: string; revision: number } & (
  { kind: "cancel" } | { kind: "replace"; slot: string; replacement: Slot }
);

/** Exclude in-flight transfers and lease settlement before accepting a changed intent. */
export function changeBatch(
  ctx: OwnerContext,
  batchId: string,
  action: Action,
  session: string | undefined,
) {
  const { owner } = ctx;
  return transaction(ctx.pool, async (db) => {
    await lockStorage(db, owner);
    await readOwnerState(db, owner, true);
    await lockUnfinishedJobs(db, owner, batchId);
    const batch = await getUploadBatch(ctx, batchId, db);
    const now = (ctx.clock ?? Date.now)();
    await confirmSession(db, owner, session, now);
    const prior = await previousAction(db, owner, batchId, action.key, action);
    if (prior) return batch;
    if (prior === false || batch.revision !== action.revision)
      throw new OperationRejectedError("conflict");
    if (batch.cancelled || now >= batch.expires)
      throw new OperationRejectedError("closed");
    await claimOperation(db, owner, action.key, "batch");
    if (action.kind === "cancel") {
      if (
        !batch.slots.some((s) =>
          ["missing", "queued", "leased", "ready"].includes(s.status),
        )
      )
        throw new OperationRejectedError("closed");
      await cancelUnfinished(db, owner, batchId);
    } else {
      const target = batch.slots.find((s) => s.key === action.slot);
      if (!target || !["failed", "quarantined"].includes(target.status))
        throw new OperationRejectedError("conflict");
      const slots = batch.slots.map(({ key, size, format, hint }) =>
        key === action.slot
          ? action.replacement
          : uploadSlotSchema.parse({ key, size, format, hint }),
      );
      const manifest = { key: batch.key, slots };
      const bytes = calculateReservationBytes(manifest);
      const usage = await usageAt(db, owner, now);
      if (
        usage.bytes - target.size + action.replacement.size >
        appConfig.upload.maxReservedBytesPerOwner
      )
        throw new OperationRejectedError("size");
      await claimOperation(db, owner, action.replacement.key, "document");
      await replaceReservation(db, owner, batchId, manifest, bytes);
    }
    await recordAction(db, owner, batchId, action.key, action);
    return getUploadBatch(ctx, batchId, db);
  });
}

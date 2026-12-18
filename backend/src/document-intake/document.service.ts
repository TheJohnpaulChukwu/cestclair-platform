import type { OwnerContext } from "../access/session.service.js";
import { readOwnerState } from "../access/owner.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { randomBytes } from "node:crypto";
import { confirmSession } from "../access/session.repository.js";
import { getUploadBatch } from "./batch.service.js";
import type { Slot } from "./batch.contract.js";
import type { IntakeStorage } from "./document-storage.port.js";
import {
  lockStorage,
  registeredKeys,
  acquireTransferLane,
  recordDocument,
  matchingReceipt,
} from "./document.repository.js";

/** Sweep only this owner's files while other intake processes are excluded. */
export function removeUnregisteredStagedFiles(
  ownerContext: OwnerContext,
  storage: IntakeStorage,
) {
  return transaction(ownerContext.pool, async (db) => {
    await readOwnerState(db, ownerContext.owner, false);
    await lockStorage(db, ownerContext.owner);
    const keys = await storage.keys();
    const registeredStorageKeys = await registeredKeys(db, ownerContext.owner);
    for (const storageKey of keys)
      if (!registeredStorageKeys.has(storageKey))
        await storage.remove(storageKey);
  });
}

/** One committed job per slot. A losing retry compares content and removes its own copy. */
export function acceptDocumentUpload(
  ownerContext: OwnerContext,
  storage: IntakeStorage,
  batchId: string,
  slotId: string,
  sessionHash: string | undefined,
  upload: (
    item: Slot,
    storageKey: string,
  ) => Promise<{ size: number; digest: string }>,
) {
  return transaction(ownerContext.pool, async (db) => {
    await acquireTransferLane(db, ownerContext.owner);
    const batch = await getUploadBatch(ownerContext, batchId, db);
    const item = batch.slots.find((candidate) => candidate.key === slotId);
    if (!item) throw new OperationRejectedError("missing");
    const clock = ownerContext.clock ?? Date.now;
    if (clock() >= batch.expires) throw new OperationRejectedError("closed");
    const storageKey = randomBytes(16).toString("hex");
    let staged;
    let now;
    try {
      staged = await upload(item, storageKey);
      await readOwnerState(db, ownerContext.owner, true);
      now = clock();
      if (now >= batch.expires) throw new OperationRejectedError("closed");
      await confirmSession(db, ownerContext.owner, sessionHash, now);
    } catch (error) {
      await storage.remove(storageKey);
      throw error;
    }
    // From the first SQL write onward a disconnected client may not know
    // whether the commit succeeded. Recovery checks the durable job first.
    const receipt = await recordDocument(
      db,
      ownerContext.owner,
      batchId,
      slotId,
      storageKey,
      staged,
      now,
    );
    if (receipt) return receipt;
    await storage.remove(storageKey);
    return matchingReceipt(
      db,
      ownerContext.owner,
      batchId,
      slotId,
      staged.digest,
    );
  });
}

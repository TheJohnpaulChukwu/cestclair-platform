import type { OwnerContext } from "../access/session.service.js";
import { readOwnerState } from "../access/owner.repository.js";
import { confirmSession } from "../access/session.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { lockStorage } from "./document.repository.js";
import {
  retainedKeys,
  reviewReceipt,
  withdrawSource,
} from "./source-lifecycle.repository.js";
import type { IntakeStorage } from "./document-storage.port.js";

/** Keep the original private even if the backing store changes during inspection. */
export async function inspectOriginal(
  ctx: OwnerContext,
  storage: IntakeStorage,
  batch: string,
  slot: string,
  session: string | undefined,
) {
  const clock = ctx.clock ?? Date.now;
  const result = await transaction(ctx.pool, async (db) => {
    await lockStorage(db, ctx.owner);
    await readOwnerState(db, ctx.owner, false);
    const source = await reviewReceipt(db, ctx.owner, batch, slot);
    if (source.disposed || clock() >= source.expires)
      throw new OperationRejectedError("missing");
    const bytes = await storage.readVerified(
      source.storage_key,
      source.bytes,
      source.fingerprint,
    );
    await confirmSession(db, ctx.owner, session, clock());
    return { bytes, expires: source.expires };
  });
  if (!result.bytes || clock() >= result.expires)
    throw new OperationRejectedError("missing");
  return result.bytes;
}

/** Commit withdrawal before deleting. Failed unlinks remain eligible on every sweep. */
export async function closeSourceReview(
  ctx: OwnerContext,
  storage: IntakeStorage,
  batch: string,
  slot: string,
  session: string | undefined,
) {
  const key = await transaction(ctx.pool, async (db) => {
    await lockStorage(db, ctx.owner);
    await readOwnerState(db, ctx.owner, false);
    const source = await reviewReceipt(db, ctx.owner, batch, slot);
    await confirmSession(db, ctx.owner, session, (ctx.clock ?? Date.now)());
    await withdrawSource(db, ctx.owner, slot);
    return source.storage_key;
  });
  return removeSources(storage, [key]);
}

async function removeSources(storage: IntakeStorage, keys: string[]) {
  let pendingDeletes = 0;
  for (const key of keys) {
    try {
      await storage.remove(key);
    } catch {
      pendingDeletes++;
    }
  }
  return { pendingDeletes };
}

/** Exclude uploads while classifying files. Never unlink a key on uncertain commit. */
export async function reconcileSources(
  ctx: OwnerContext,
  storage: IntakeStorage,
) {
  const obsolete = await transaction(ctx.pool, async (db) => {
    await readOwnerState(db, ctx.owner, false);
    await lockStorage(db, ctx.owner);
    const keys = await storage.keys();
    const keep = await retainedKeys(
      db,
      ctx.owner,
      await storage.completeKeys(),
      (ctx.clock ?? Date.now)(),
    );
    return keys.filter((key) => !keep.has(key));
  });
  return removeSources(storage, obsolete);
}

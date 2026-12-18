import type { Access } from "../access/session.service.js";
import { readOwnerState } from "../access/owner.repository.js";
import { Refusal } from "../common/refusal.error.js";
import { transaction } from "../infrastructure/database/transaction.manager.js";
import { randomBytes } from "node:crypto";
import { confirmSession } from "../access/session.repository.js";
import { lookup } from "./batch.service.js";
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
export function recover(ctx: Access, storage: IntakeStorage) {
  return transaction(ctx.pool, async (db) => {
    await readOwnerState(db, ctx.owner, false);
    await lockStorage(db, ctx.owner);
    const keys = await storage.keys();
    const live = await registeredKeys(db, ctx.owner);
    for (const key of keys) if (!live.has(key)) await storage.remove(key);
  });
}

/** One committed job per slot. A losing retry compares content and removes its own copy. */
export function accept(
  ctx: Access,
  storage: IntakeStorage,
  id: string,
  slot: string,
  session: string | undefined,
  upload: (
    item: Slot,
    key: string,
  ) => Promise<{ size: number; digest: string }>,
) {
  return transaction(ctx.pool, async (db) => {
    await acquireTransferLane(db, ctx.owner);
    const batch = await lookup(ctx, id, db);
    const item = batch.slots.find((candidate) => candidate.key === slot);
    if (!item) throw new Refusal("missing");
    const clock = ctx.clock ?? Date.now;
    if (clock() >= batch.expires) throw new Refusal("closed");
    const key = randomBytes(16).toString("hex");
    let staged;
    let now;
    try {
      staged = await upload(item, key);
      await readOwnerState(db, ctx.owner, true);
      now = clock();
      if (now >= batch.expires) throw new Refusal("closed");
      await confirmSession(db, ctx.owner, session, now);
    } catch (error) {
      await storage.remove(key);
      throw error;
    }
    // From the first SQL write onward a disconnected client may not know
    // whether the commit succeeded. Recovery checks the durable job first.
    const saved = await recordDocument(
      db,
      ctx.owner,
      id,
      slot,
      key,
      staged,
      now,
    );
    if (saved) return saved;
    await storage.remove(key);
    return matchingReceipt(db, ctx.owner, id, slot, staged.digest);
  });
}

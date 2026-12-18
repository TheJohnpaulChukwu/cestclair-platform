import { randomBytes } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { confirmSession, type Access } from "../access.js";
import { originalExpiresAt } from "../extraction.js";
import { claim } from "../operations.js";
import { state, Refusal } from "../posting.js";
import {
  manifest,
  MiB,
  reservation,
  type Manifest,
  type Slot,
} from "./contract.js";
import type { IntakeStorage } from "./storage.js";

const batchRow = z.object({
  id: z.uuid(),
  manifest,
  expires: z.coerce.number().int(),
  received: z.array(z.uuid()),
});
const receipt = z.object({
  batch: z.uuid(),
  slot: z.uuid(),
  job: z.uuid(),
  received: z.coerce.number().int(),
});
const query = `select b.id,b.manifest,b.expires,
 array(select j.slot from ledger.import_jobs j where j.owner=b.owner and j.batch=b.id) as received
 from ledger.import_batches b where b.owner=$1`;

/** Return only owner-visible identifiers, progress and metadata. Never expose storage keys. */
function progress(row: unknown, now: number) {
  const { id, manifest: input, received, expires } = batchRow.parse(row);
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

/** Keep unknown commit outcomes recoverable. Never infer rollback from a lost reply. */
export async function transaction<T>(
  pool: pg.Pool,
  run: (client: pg.PoolClient) => Promise<T>,
) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query("begin");
    const result = await run(db);
    await db.query("commit");
    return result;
  } catch (error) {
    try {
      await db.query("rollback");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    db.release(discard);
  }
}

/** Reserve ordered operations under the same owner lock used by manual writes. */
export function reserve(ctx: Access, input: Manifest) {
  const bytes = reservation(input);
  return transaction(ctx.pool, async (db) => {
    await state(db, ctx.owner, true);
    const now = (ctx.clock ?? Date.now)();
    // Replay the original reservation. Only GET reports live progress.
    const prior = (
      await db.query(
        "select id,manifest,expires,array[]::uuid[] as received from ledger.import_batches where owner=$1 and operation=$2",
        [ctx.owner, input.key],
      )
    ).rows[0];
    if (prior) {
      if (
        JSON.stringify(batchRow.parse(prior).manifest) !== JSON.stringify(input)
      )
        throw new Refusal("conflict");
      return progress(prior, now);
    }
    const used = await db.query(
      "select coalesce(sum(reserved),0) as bytes,count(*) as batches from ledger.import_batches where owner=$1 and expires>$2",
      [ctx.owner, now],
    );
    const usage = z
      .object({
        bytes: z.coerce.number().int().nonnegative(),
        batches: z.coerce.number().int().nonnegative(),
      })
      .parse(used.rows[0]);
    // Until the queue has a completion lifecycle, each unexpired batch reserves capacity.
    if (usage.bytes + bytes > 120 * MiB || usage.batches >= 2)
      throw new Refusal("size");
    await claim(db, ctx.owner, input.key, "batch");
    for (const item of input.slots)
      await claim(db, ctx.owner, item.key, "document");
    const created = await db.query(
      `insert into ledger.import_batches(owner,operation,manifest,reserved,created,expires)
 values ($1,$2,$3,$4,$5,$6) returning id,manifest,expires,array[]::uuid[] as received`,
      [ctx.owner, input.key, input, bytes, now, originalExpiresAt(now)],
    );
    return progress(created.rows[0], now);
  });
}

/** Poll recent batches without extending the session. */
export async function recent(ctx: Access) {
  const rows = await ctx.pool.query(
    query + " order by b.created desc,b.id limit 128",
    [ctx.owner],
  );
  const now = (ctx.clock ?? Date.now)();
  return rows.rows.map((row) => progress(row, now));
}

/** Owner lookup also works for expired manifests that no longer accept uploads. */
export async function lookup(
  ctx: Access,
  id: string,
  db: pg.Pool | pg.PoolClient = ctx.pool,
) {
  const row = (await db.query(query + " and b.id=$2", [ctx.owner, id])).rows[0];
  if (!row) throw new Refusal("missing");
  return progress(row, (ctx.clock ?? Date.now)());
}

/** Sweep only this owner's files while other intake processes are excluded. */
export function recover(ctx: Access, storage: IntakeStorage) {
  return transaction(ctx.pool, async (db) => {
    await state(db, ctx.owner, false);
    await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
      ctx.owner,
    ]);
    const keys = await storage.keys();
    const live = new Set(
      (
        await db.query(
          "select storage_key from ledger.import_jobs where owner=$1",
          [ctx.owner],
        )
      ).rows.map((row) => z.string().parse(row.storage_key)),
    );
    for (const key of keys) if (!live.has(key)) await storage.remove(key);
  });
}

/** Pin at most two transfers per owner without locking any financial rows during I/O. */
async function lane(db: pg.PoolClient, owner: string) {
  await db.query(
    "select pg_advisory_xact_lock_shared(hashtextextended($1,0))",
    [owner],
  );
  for (const n of [1, 2]) {
    const lock = await db.query(
      "select pg_try_advisory_xact_lock(hashtextextended($1,$2)) as acquired",
      [owner, n],
    );
    if (lock.rows[0].acquired === true) return;
  }
  throw new Refusal("busy");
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
    await lane(db, ctx.owner);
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
      await state(db, ctx.owner, true);
      now = clock();
      if (now >= batch.expires) throw new Refusal("closed");
      await confirmSession(db, ctx.owner, session, now);
    } catch (error) {
      await storage.remove(key);
      throw error;
    }
    // From the first SQL write onward a disconnected client may not know
    // whether the commit succeeded. Recovery checks the durable job first.
    const saved = await db.query(
      `insert into ledger.import_jobs(owner,batch,slot,storage_key,fingerprint,bytes,received)
 values($1,$2,$3,$4,$5,$6,$7) on conflict(owner,slot) do nothing returning batch,slot,job,received`,
      [ctx.owner, id, slot, key, staged.digest, staged.size, now],
    );
    if (saved.rowCount) return receipt.parse(saved.rows[0]);
    await storage.remove(key);
    const prior = await db.query(
      "select batch,slot,job,received from ledger.import_jobs where owner=$1 and batch=$2 and slot=$3 and fingerprint=$4",
      [ctx.owner, id, slot, staged.digest],
    );
    if (!prior.rowCount) throw new Refusal("conflict");
    return receipt.parse(prior.rows[0]);
  });
}

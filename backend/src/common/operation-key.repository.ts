import type pg from "pg";
import { OperationRejectedError } from "./operation-rejected.error.js";

// Under the owner lock. Existing route-specific receipts replay before claiming.
// Even an already-open month must bind the key without advancing plan revisions.
/** Reserve an owner-wide key after checking the original route for a replay. */
export async function claimOperation(
  db: pg.PoolClient,
  owner: string,
  key: string,
  route: "plan" | "transaction" | "cancel" | "batch" | "document",
  intent?: string,
  noChange?: number,
) {
  const old = (
    await db.query(
      "select route,noop_intent,noop_rev from ledger.operations where owner=$1 and operation=$2",
      [owner, key],
    )
  ).rows[0];
  if (old) {
    if (route === "cancel" && old.route === "cancel") return;
    if (route === "plan" && old.route === "plan" && old.noop_intent === intent)
      return { rev: Number(old.noop_rev) };
    throw new OperationRejectedError("conflict");
  }
  await db.query("insert into ledger.operations values($1,$2,$3,$4,$5)", [
    owner,
    key,
    route,
    noChange === undefined ? null : intent,
    noChange,
  ]);
}

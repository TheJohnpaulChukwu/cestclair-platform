import type pg from "pg";
import { Refusal } from "../common/refusal.error.js";
import { safeInteger } from "../infrastructure/database/integer.parser.js";

/** Verify the database role and owner status, optionally locking before a write. */
export async function readOwnerState(
  db: pg.PoolClient,
  owner: string,
  lock: boolean,
) {
  const {
    rows: [row],
  } = await db.query(
    "select l,r,closed_months,suspended from ledger.owners where owner=$1 and owner=current_user" +
      (lock ? " for update" : ""),
    [owner],
  );
  if (!row) throw new Refusal("denied");
  if (row.suspended) throw new Refusal("integrity");
  return {
    l: safeInteger(row.l),
    r: safeInteger(row.r),
    closed: row.closed_months as string[],
  };
}

import type pg from "pg";
import { readOwnerState } from "../access/owner.repository.js";
import { safeInteger } from "../infrastructure/database/integer.parser.js";
import {
  calculateLedgerTotals,
  type LedgerSnapshot,
  type TransactionReceipt,
} from "../../../shared/contracts/manual-transactions.js";
import { readPlans } from "../financial-planning/financial-planning.repository.js";

/** Read rows, audit history and plans inside the caller's repeatable snapshot. */
export async function readLedgerSnapshot(
  db: pg.PoolClient,
  owner: string,
  afterVersion?: () => Promise<void>,
): Promise<LedgerSnapshot> {
  const { ledgerRevision, workspaceRevision } = await readOwnerState(
    db,
    owner,
    false,
  );
  await afterVersion?.();
  const result = await db.query(
    "select id,effective::text as date,merchant,kind,account,pending,posted::text,related,category,category_id,cents,rev,(select json_agg(json_build_object('operation',operation,'action',action,'rev',a.rev,'reason',reason,'cents',a.cents,'category',new_category) order by a.rev desc) from ledger.audit a where a.owner=e.owner and a.event=e.id) history from ledger.events e where owner=$1 order by effective,id",
    [owner],
  );
  const rows = result.rows.map((item) => ({
    id: item.id,
    date: item.date,
    merchant: item.merchant,
    kind: item.kind,
    account: item.account,
    pending: item.pending,
    related: item.related,
    posted: item.posted,
    category: item.category,
    categoryId: item.category_id,
    history: item.history ?? [],
    rev: safeInteger(item.rev),
    cents: safeInteger(item.cents),
  }));
  return {
    l: ledgerRevision,
    r: workspaceRevision,
    rows,
    plans: await readPlans(db, owner),
    ...calculateLedgerTotals(rows),
  };
}

/** Return a previously committed operation for this owner, if present. */
export async function readReceipt(
  db: pg.PoolClient,
  owner: string,
  operationKey: string,
): Promise<TransactionReceipt | null> {
  const result = await db.query(
    "select result from ledger.receipts where owner=$1 and operation=$2",
    [owner, operationKey],
  );
  return result.rows[0]?.result ?? null;
}

/** Check existence without fetching the original receipt during conflict resolution. */
export async function hasReceipt(
  db: pg.PoolClient,
  owner: string,
  operationKey: string,
) {
  const saved = await db.query(
    "select 1 from ledger.receipts where owner=$1 and operation=$2",
    [owner, operationKey],
  );
  return saved.rowCount === 1;
}

/** Persist the cancellation after the caller locks the owner and claims the key. */
export async function cancelOperation(
  db: pg.PoolClient,
  owner: string,
  operationKey: string,
) {
  await db.query(
    "insert into ledger.cancelled values($1,$2) on conflict do nothing",
    [owner, operationKey],
  );
}

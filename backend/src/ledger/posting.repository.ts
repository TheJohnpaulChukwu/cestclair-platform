import type pg from "pg";
import { safeInteger } from "../infrastructure/database/integer.parser.js";
import type {
  ManualTransactionCommand,
  TransactionReceipt,
} from "../../../shared/contracts/manual-transactions.js";

type Posting = {
  id: string;
  month: string;
  cents: number;
  rev: number;
  category: string;
  categoryId: string | null;
  previous: number | null;
  oldCategory: string | null;
  previousCategoryId: string | null;
  wasPending: boolean;
  previousPostedDate: string | null;
  pending: boolean;
  posted: string | null;
  intent: string;
};

/** Find the original intent before applying current revision checks. */
export async function previousPosting(
  db: pg.PoolClient,
  owner: string,
  key: string,
) {
  const { rows } = await db.query(
    "select intent,result from ledger.receipts where owner=$1 and operation=$2",
    [owner, key],
  );
  return rows[0];
}

/** Match a free opposite account at the exact amount and reviewed revision. */
export async function counterpartExists(
  db: pg.PoolClient,
  owner: string,
  related: string,
  cents: number,
  account: string | undefined,
  relatedRev: number,
) {
  const { rows } = await db.query(
    `select 1 from ledger.events a
          where a.owner=$1 and a.id=$2 and a.kind='repayment'
            and a.related is null and a.cents=$3 and a.rev=$5
            and ((a.account='card' and $4 in ('chequing','savings'))
              or (a.account in ('chequing','savings') and $4='card'))
            and not exists(select 1 from ledger.events b where b.owner=a.owner and b.related=a.id)`,
    [owner, related, cents, account, relatedRev],
  );
  return rows.length > 0;
}

/** Check the purchase revision under the same owner lock as the refund. */
export async function purchaseExists(
  db: pg.PoolClient,
  owner: string,
  related: string,
  relatedRev: number,
) {
  const { rows } = await db.query(
    "select 1 from ledger.events where owner=$1 and id=$2 and kind='purchase' and rev=$3",
    [owner, related, relatedRev],
  );
  return rows.length > 0;
}

/** Load the current entry and revision before editing. */
export async function currentEvent(
  db: pg.PoolClient,
  owner: string,
  id: string,
) {
  const { rows } = await db.query(
    "select rev,cents,category,category_id,pending,posted::text,effective::text as day from ledger.events where owner=$1 and id=$2",
    [owner, id],
  );
  return rows[0];
}

/** Read only an edit at the requested revision for undo. */
export async function originalEdit(
  db: pg.PoolClient,
  owner: string,
  id: string,
  operation: string,
  rev: number,
) {
  const { rows } = await db.query(
    "select previous,old_category,old_category_id,was_pending,prior_posted::text from ledger.audit where owner=$1 and event=$2 and operation=$3 and rev=$4 and action='edit'",
    [owner, id, operation, rev],
  );
  return rows[0];
}

/** Check both sides of the repayment link before changing an amount. */
export async function pairedRepayment(
  db: pg.PoolClient,
  owner: string,
  id: string,
) {
  const { rows } = await db.query(
    "select 1 from ledger.events where owner=$1 and kind='repayment' and (related=$2 or (id=$2 and related is not null))",
    [owner, id],
  );
  return rows.length > 0;
}

/** Persist the entry, revisions, audit and receipt inside the caller's owner transaction. */
export async function persistPosting(
  db: pg.PoolClient,
  owner: string,
  command: ManualTransactionCommand,
  posting: Posting,
): Promise<TransactionReceipt> {
  const {
    id,
    month,
    cents,
    rev,
    category,
    categoryId,
    previous,
    oldCategory,
    previousCategoryId,
    wasPending,
    previousPostedDate,
    pending,
    posted,
    intent,
  } = posting;
  if (command.action === "add") {
    await db.query(
      "insert into ledger.events(owner,id,effective,merchant,category,cents,rev,kind,account,pending,related,category_id) values($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$10,$11)",
      [
        owner,
        id,
        command.date,
        command.merchant,
        command.category,
        cents,
        command.kind ?? "purchase",
        command.account ?? "unknown",
        pending,
        command.related,
        categoryId,
      ],
    );
  } else {
    await db.query(
      "update ledger.events set cents=$3,rev=$4,category=$5,pending=$6,posted=$7,category_id=$8 where owner=$1 and id=$2",
      [owner, id, cents, rev, category, pending, posted, categoryId],
    );
  }
  const sum = await db.query(
    "select sum(cents) as total from ledger.events where owner=$1",
    [owner],
  );
  safeInteger(sum.rows[0].total);
  const updated = await db.query(
    "update ledger.owners set l=l+1,r=r+1 where owner=$1 returning l,r",
    [owner],
  );
  const receipt = {
    id,
    key: command.key,
    cents,
    rev,
    l: safeInteger(updated.rows[0].l),
    r: safeInteger(updated.rows[0].r),
  };
  await db.query(
    `insert into ledger.audit(owner,actor,operation,event,rev,action,previous,cents,reason,affected_month,compensates,old_category,new_category,was_pending,prior_posted,posted_on,old_category_id,new_category_id)
 values($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [
      owner,
      command.key,
      id,
      rev,
      command.action,
      previous,
      cents,
      command.action === "add" ? null : command.reason,
      month,
      command.action === "undo" ? command.operation : null,
      oldCategory,
      category,
      wasPending,
      previousPostedDate,
      posted,
      previousCategoryId,
      categoryId,
    ],
  );
  await db.query(
    "insert into ledger.receipts(owner,operation,intent,result) values($1,$2,$3,$4)",
    [owner, command.key, intent, receipt],
  );
  return receipt;
}

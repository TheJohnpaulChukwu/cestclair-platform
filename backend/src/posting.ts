import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import type { Command, Receipt, View } from "../../shared/contracts/manual.js";

export class Refusal extends Error {}
export function safe(value: string | bigint) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Refusal("range");
  return n;
}
export async function state(db: pg.PoolClient, owner: string, lock: boolean) {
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
    l: safe(row.l),
    r: safe(row.r),
    closed: row.closed_months as string[],
  };
}

export async function snapshot(
  db: pg.PoolClient,
  owner: string,
  afterVersion?: () => Promise<void>,
): Promise<View> {
  const { l, r } = await state(db, owner, false);
  await afterVersion?.();
  const result = await db.query(
    "select id,effective::text as date,merchant,category,cents,rev from ledger.events where owner=$1 order by effective,id",
    [owner],
  );
  const rows = result.rows.map((item) => ({
    id: item.id,
    date: item.date,
    merchant: item.merchant,
    category: item.category,
    rev: safe(item.rev),
    cents: safe(item.cents),
  }));
  return {
    l,
    r,
    rows,
    total: safe(rows.reduce((sum, row) => sum + BigInt(row.cents), 0n)),
  };
}

export async function post(
  db: pg.PoolClient,
  owner: string,
  c: Command,
  locked?: () => Promise<void>,
): Promise<Receipt> {
  const basis = await state(db, owner, true);
  await locked?.();
  // Parsed schema fixes field order. Action binds the operation and target.
  const intent = createHash("sha256").update(JSON.stringify(c)).digest("hex");
  const old = (
    await db.query(
      "select intent,result from ledger.receipts where owner=$1 and operation=$2",
      [owner, c.key],
    )
  ).rows[0];
  if (old) {
    if (old.intent !== intent) throw new Refusal("conflict");
    return old.result;
  }
  let id: string, month: string, cents: number, rev: number;
  let previous: number | null = null;
  if (c.action === "add") {
    id = randomUUID();
    month = c.date.slice(0, 7);
    cents = c.cents;
    rev = 1;
  } else {
    id = c.id;
    const event = (
      await db.query(
        "select rev,cents,effective::text as day from ledger.events where owner=$1 and id=$2",
        [owner, id],
      )
    ).rows[0];
    if (!event) throw new Refusal("missing");
    if (safe(event.rev) !== c.rev) throw new Refusal("conflict");
    month = event.day.slice(0, 7);
    previous = safe(event.cents);
    rev = safe(BigInt(event.rev) + 1n);
    if (c.action === "edit") cents = c.cents;
    else {
      const source = (
        await db.query(
          "select previous from ledger.audit where owner=$1 and event=$2 and operation=$3 and rev=$4 and action='edit'",
          [owner, id, c.operation, c.rev],
        )
      ).rows[0];
      if (!source) throw new Refusal("conflict");
      cents = safe(source.previous);
    }
  }
  if (basis.closed.includes(month)) throw new Refusal("closed");
  if (c.action === "add") {
    await db.query(
      "insert into ledger.events(owner,id,effective,merchant,category,cents,rev) values($1,$2,$3,$4,$5,$6,1)",
      [owner, id, c.date, c.merchant, c.category, cents],
    );
  } else {
    await db.query(
      "update ledger.events set cents=$3,rev=$4 where owner=$1 and id=$2",
      [owner, id, cents, rev],
    );
  }
  const sum = await db.query(
    "select sum(cents) as total from ledger.events where owner=$1",
    [owner],
  );
  safe(sum.rows[0].total);
  const updated = await db.query(
    "update ledger.owners set l=l+1,r=r+1 where owner=$1 returning l,r",
    [owner],
  );
  const receipt = {
    id,
    key: c.key,
    cents,
    rev,
    l: safe(updated.rows[0].l),
    r: safe(updated.rows[0].r),
  };
  await db.query(
    `insert into ledger.audit(owner,actor,operation,event,rev,action,previous,cents,reason,affected_month,compensates)
 values($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      owner,
      c.key,
      id,
      rev,
      c.action,
      previous,
      cents,
      c.action === "add" ? null : c.reason,
      month,
      c.action === "undo" ? c.operation : null,
    ],
  );
  await db.query(
    "insert into ledger.receipts(owner,operation,intent,result) values($1,$2,$3,$4)",
    [owner, c.key, intent, receipt],
  );
  return receipt;
}

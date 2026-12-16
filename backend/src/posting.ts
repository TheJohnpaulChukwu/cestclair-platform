import { allowanceId, current } from "../../shared/contracts/plans.js";
import { claim } from "./operations.js";
import { appendPlan, readPlans } from "./plans.js";
import { totals } from "../../shared/contracts/manual.js";
import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import type { Command, Receipt, View } from "../../shared/contracts/manual.js";

/**
 * Identifies a rejected ledger request so callers can report why it failed.
 *
 * @remarks
 * Use a controlled reason code as the message. Keep financial details and
 * raw database errors out of the rejection passed to callers.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-14
 */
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
    rev: safe(item.rev),
    cents: safe(item.cents),
  }));
  return {
    l,
    r,
    rows,
    plans: await readPlans(db, owner),
    ...totals(rows),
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
  await claim(db, owner, c.key, "transaction");
  let pending: boolean,
    wasPending = false,
    prior: string | null = null,
    posted: string | null = null;
  let id: string, month: string, cents: number, rev: number;
  let oldId: string | null = null,
    categoryId: string | null = null;
  let category: string,
    oldCategory: string | null = null;
  let previous: number | null = null;
  if (c.action === "add") {
    pending = c.pending ?? false;
    if (pending && c.kind && c.kind !== "purchase")
      throw new Refusal("invalid");
    if (c.kind === "repayment") {
      if (c.payment === "independent") {
        if (c.related || c.relatedRev) throw new Refusal("invalid");
      } else {
        if (c.payment !== "counterpart" || !c.related || !c.relatedRev)
          throw new Refusal("invalid");
        // The owner lock serializes link checks with competing adds and edits.
        const match = await db.query(
          `select 1 from ledger.events a
          where a.owner=$1 and a.id=$2 and a.kind='repayment'
            and a.related is null and a.cents=$3 and a.rev=$5
            and ((a.account='card' and $4 in ('chequing','savings'))
              or (a.account in ('chequing','savings') and $4='card'))
            and not exists(select 1 from ledger.events b where b.owner=a.owner and b.related=a.id)`,
          [owner, c.related, c.cents, c.account, c.relatedRev],
        );
        if (!match.rowCount) throw new Refusal("conflict");
      }
    } else if (c.payment) {
      throw new Refusal("invalid");
    } else if (c.related) {
      // Bind the reviewed purchase under the same owner lock as its edits.
      // Exact historical retries have already returned above.
      if (c.kind !== "refund" || !c.relatedRev) throw new Refusal("invalid");
      const purchase = await db.query(
        "select 1 from ledger.events where owner=$1 and id=$2 and kind='purchase' and rev=$3",
        [owner, c.related, c.relatedRev],
      );
      if (!purchase.rowCount) throw new Refusal("conflict");
    } else if (c.relatedRev) {
      throw new Refusal("invalid");
    }
    id = randomUUID();
    category = c.category;
    month = c.date.slice(0, 7);
    cents = c.cents;
    rev = 1;
  } else {
    id = c.id;
    const event = (
      await db.query(
        "select rev,cents,category,category_id,pending,posted::text,effective::text as day from ledger.events where owner=$1 and id=$2",
        [owner, id],
      )
    ).rows[0];
    if (!event) throw new Refusal("missing");
    if (safe(event.rev) !== c.rev) throw new Refusal("conflict");
    month = event.day.slice(0, 7);
    previous = safe(event.cents);
    wasPending = pending = event.pending;
    prior = posted = event.posted;
    rev = safe(BigInt(event.rev) + 1n);
    oldCategory = event.category;
    oldId = categoryId = event.category_id;
    if (c.action === "edit") {
      if (
        (c.cents !== undefined && !c.reason) ||
        (c.cents === undefined && !c.category)
      )
        throw new Refusal("invalid");
      if (c.posted) {
        if (
          !pending ||
          !c.reason ||
          c.posted < event.day ||
          basis.closed.includes(c.posted.slice(0, 7))
        )
          throw new Refusal("invalid");
        pending = false;
        posted = c.posted;
      }
      category = c.category ?? event.category;
      cents = c.cents ?? previous;
    } else {
      const source = (
        await db.query(
          "select previous,old_category,old_category_id,was_pending,prior_posted::text from ledger.audit where owner=$1 and event=$2 and operation=$3 and rev=$4 and action='edit'",
          [owner, id, c.operation, c.rev],
        )
      ).rows[0];
      if (!source) throw new Refusal("conflict");
      cents = safe(source.previous);
      pending = source.was_pending ?? false;
      posted = source.prior_posted;
      category = source.old_category ?? event.category;
      categoryId = source.old_category_id;
    }
  }
  if (c.action !== "add") {
    if (
      previous !== cents &&
      (
        await db.query(
          "select 1 from ledger.events where owner=$1 and kind='repayment' and (related=$2 or (id=$2 and related is not null))",
          [owner, id],
        )
      ).rowCount
    )
      throw new Refusal("paired");
    const allocated =
      (await readPlans(db, owner)).assignments?.[id]?.parts.reduce(
        (sum, x) => sum + x.cents,
        0,
      ) ?? 0;
    if (allocated > cents) throw new Refusal("invalid");
  }
  if (basis.closed.includes(month)) throw new Refusal("closed");
  if (c.action === "add" || (c.action === "edit" && c.category !== undefined)) {
    const config = await readPlans(db, owner);
    const eligible = config.defaults.some((d) => d.month <= month);
    const planned = !!config.months[month] || eligible;
    if (c.planRev !== undefined && c.planRev !== config.rev)
      throw new Refusal("conflict");
    const supplied =
      c.planRev !== undefined ||
      c.planMonth !== undefined ||
      c.categoryId !== undefined;
    if (planned || supplied) {
      if (
        c.planRev === undefined ||
        c.planMonth === undefined ||
        c.categoryId === undefined
      )
        throw new Refusal("invalid");
      const pair = current(config, month);
      if (c.planMonth !== month || allowanceId(pair, category) !== c.categoryId)
        throw new Refusal("conflict");
      categoryId = c.categoryId;
      if (eligible && !config.months[month]) {
        config.months[month] = pair;
        await appendPlan(
          db,
          owner,
          config,
          c.key,
          JSON.stringify({ firstUse: month, posting: intent }),
        );
      }
    } else categoryId = null;
  } else if (
    c.action === "edit" &&
    (c.categoryId !== undefined ||
      c.planMonth !== undefined ||
      c.planRev !== undefined)
  ) {
    throw new Refusal("invalid");
  }
  if (c.action === "add") {
    await db.query(
      "insert into ledger.events(owner,id,effective,merchant,category,cents,rev,kind,account,pending,related,category_id) values($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$10,$11)",
      [
        owner,
        id,
        c.date,
        c.merchant,
        c.category,
        cents,
        c.kind ?? "purchase",
        c.account ?? "unknown",
        pending,
        c.related,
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
    `insert into ledger.audit(owner,actor,operation,event,rev,action,previous,cents,reason,affected_month,compensates,old_category,new_category,was_pending,prior_posted,posted_on,old_category_id,new_category_id)
 values($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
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
      oldCategory,
      category,
      wasPending,
      prior,
      posted,
      oldId,
      categoryId,
    ],
  );
  await db.query(
    "insert into ledger.receipts(owner,operation,intent,result) values($1,$2,$3,$4)",
    [owner, c.key, intent, receipt],
  );
  return receipt;
}

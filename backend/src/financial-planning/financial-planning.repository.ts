import type pg from "pg";
import type { FinancialPlans } from "../../../shared/contracts/financial-planning.js";

/** Use an empty revision until the first saved plan. */
export async function readPlans(
  db: pg.PoolClient,
  owner: string,
): Promise<FinancialPlans> {
  const { rows } = await db.query(
    "select body from ledger.plans where owner=$1 order by rev desc limit 1",
    [owner],
  );
  return rows[0]?.body ?? { rev: 0, profiles: [], defaults: [], months: {} };
}

/** Append a new revision, sharing the posting key on first use. */
export async function appendPlan(
  db: pg.PoolClient,
  owner: string,
  plans: FinancialPlans,
  key: string,
  intent: string,
) {
  plans.rev++;
  await db.query("insert into ledger.plans values($1,$2,$3,$4,$5)", [
    owner,
    plans.rev,
    key,
    intent,
    plans,
  ]);
}

/** Find the revision and intent of a previous plan operation. */
export async function previousPlan(
  db: pg.PoolClient,
  owner: string,
  key: string,
) {
  const { rows } = await db.query(
    "select rev,intent from ledger.plans where owner=$1 and operation=$2",
    [owner, key],
  );
  return rows[0];
}

/** Read the entry that supplies the assignment limit. */
export async function assignmentEvent(
  db: pg.PoolClient,
  owner: string,
  eventId: string,
) {
  const { rows } = await db.query(
    "select effective::text as date,cents,kind from ledger.events where owner=$1 and id=$2",
    [owner, eventId],
  );
  return rows[0];
}

/** Advance the workspace revision once for a standalone change. */
export async function advanceWorkspaceRevision(
  db: pg.PoolClient,
  owner: string,
) {
  await db.query("update ledger.owners set r=r+1 where owner=$1", [owner]);
}

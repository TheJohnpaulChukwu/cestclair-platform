import type pg from "pg";
import { OperationRejectedError } from "../common/operation-rejected.error.js";

export const sessionLifetimeSeconds = 7 * 86400;
const sessionIdleTimeoutMs = 30 * 60000;

/** Serialize final receipt against logout without renewing a revoked or expired session. */
export async function confirmSession(
  db: pg.PoolClient,
  owner: string,
  sessionHash: string | undefined,
  now: number,
) {
  const active = await db.query(
    "select 1 from ledger.sessions where owner=$1 and digest=$2 and issued>$3 and touched>$4 for share",
    [
      owner,
      sessionHash,
      now - sessionLifetimeSeconds * 1000,
      now - sessionIdleTimeoutMs,
    ],
  );
  if (!active.rowCount) throw new OperationRejectedError("expired");
}

/** A passive poll checks validity without extending the idle deadline. */
export async function authenticate(
  pool: pg.Pool,
  owner: string,
  sessionHash: string,
  now: number,
  isPassivePoll: boolean,
) {
  const result = await pool.query(
    "update ledger.sessions s set touched=case when $6 then touched else $1 end where owner=$2 and digest=$3 and issued>$4 and touched>$5 and exists(select 1 from ledger.owners where owner=$2 and not suspended) returning issued",
    [
      now,
      owner,
      sessionHash,
      now - sessionLifetimeSeconds * 1000,
      now - sessionIdleTimeoutMs,
      isPassivePoll,
    ],
  );
  return result.rowCount === 1;
}

/** Look up a verifier only when the owner is active. */
export async function findActiveOwnerPasswordHash(
  pool: pg.Pool,
  owner: string,
) {
  const result = await pool.query(
    "select hash from ledger.login join ledger.owners using(owner) where owner=$1 and not suspended",
    [owner],
  );
  const hash: unknown = result.rows[0]?.hash;
  return typeof hash === "string" ? hash : undefined;
}

/** Prune expired sessions before persisting the new digest. */
export async function saveSession(
  pool: pg.Pool,
  owner: string,
  hash: string,
  now: number,
) {
  await pool.query(
    "delete from ledger.sessions where touched<=$1 or issued<=$2",
    [now - sessionIdleTimeoutMs, now - sessionLifetimeSeconds * 1000],
  );
  await pool.query("insert into ledger.sessions values($1,$2,$3,$3)", [
    owner,
    hash,
    now,
  ]);
}

/** Revoke only the current owner's session. */
export async function revokeSession(
  pool: pg.Pool,
  owner: string,
  sessionHash: string | undefined,
) {
  await pool.query("delete from ledger.sessions where owner=$1 and digest=$2", [
    owner,
    sessionHash,
  ]);
}

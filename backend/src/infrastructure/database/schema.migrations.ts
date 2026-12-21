import { batchActionsMigration } from "./migrations/batch-actions.migration.js";
import { sourceDisposalMigration } from "./migrations/source-disposal.migration.js";
import { documentResultsMigration } from "./migrations/document-results.migration.js";
import { receiptIntegrityMigration } from "./migrations/receipt-integrity.migration.js";
import { deliveryPolicyMigration } from "./migrations/delivery-policy.migration.js";
import { deliveryMigration } from "./migrations/job-processing.migration.js";
import { intakeMigration } from "./migrations/document-intake.migration.js";
import { createHash } from "node:crypto";
import type pg from "pg";

// Immutable v1. Append future versions, never edit an applied definition.
const initial = `
CREATE SCHEMA ledger;
CREATE TABLE ledger.migrations(version int PRIMARY KEY, digest text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ledger.owners(
 owner text PRIMARY KEY, l bigint NOT NULL DEFAULT 0 CHECK(l>=0),
 r bigint NOT NULL DEFAULT 0 CHECK(r>=l), closed_months text[] NOT NULL DEFAULT '{}',
 suspended boolean NOT NULL DEFAULT false
);
CREATE TABLE ledger.events(
 owner text REFERENCES ledger.owners, id uuid NOT NULL, effective date NOT NULL,
 posted date, merchant text NOT NULL, category text NOT NULL,
 kind text NOT NULL DEFAULT 'purchase' CHECK(kind='purchase'),
 currency text NOT NULL DEFAULT 'CAD' CHECK(currency='CAD'),
 cents bigint NOT NULL CHECK(cents BETWEEN 1 AND 9007199254740991),
 rev bigint NOT NULL CHECK(rev>0), PRIMARY KEY(owner,id)
);
CREATE TABLE ledger.audit(
 owner text NOT NULL, operation uuid NOT NULL, event uuid NOT NULL, rev bigint NOT NULL,
 actor text NOT NULL CHECK(actor=owner), action text NOT NULL CHECK(action IN ('add','edit','undo')),
 previous bigint, cents bigint NOT NULL, reason text, affected_month text NOT NULL,
 compensates uuid, decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner,operation), UNIQUE(owner,event,rev),
 FOREIGN KEY(owner,event) REFERENCES ledger.events,
 FOREIGN KEY(owner,compensates) REFERENCES ledger.audit
);
CREATE TABLE ledger.receipts(
 owner text NOT NULL, operation uuid NOT NULL, intent text NOT NULL, result jsonb NOT NULL,
 PRIMARY KEY(owner,operation), FOREIGN KEY(owner,operation) REFERENCES ledger.audit
);
GRANT USAGE ON SCHEMA ledger TO ledger_writer;
GRANT SELECT ON ALL TABLES IN SCHEMA ledger TO ledger_writer;
GRANT INSERT ON ledger.events, ledger.audit, ledger.receipts TO ledger_writer;
GRANT UPDATE(cents,rev) ON ledger.events TO ledger_writer;
GRANT UPDATE(l,r) ON ledger.owners TO ledger_writer;
ALTER TABLE ledger.owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger.audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger.receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY bound ON ledger.owners TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
CREATE POLICY bound ON ledger.events TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
CREATE POLICY bound ON ledger.audit TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
CREATE POLICY bound ON ledger.receipts TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
`;
export const digest = createHash("sha256").update(initial).digest("hex");

const steps = [
  initial,
  "create index events_by_owner_date on ledger.events(owner,effective,id); create index audit_by_event on ledger.audit(owner,event,rev desc);",
  `
CREATE TABLE ledger.login(owner text primary key references ledger.owners, hash text not null);
CREATE TABLE ledger.sessions(owner text references ledger.owners, digest text primary key, issued bigint not null, touched bigint not null);
ALTER TABLE ledger.login ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger.sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY bound ON ledger.login TO ledger_writer USING(owner=current_user);
CREATE POLICY bound ON ledger.sessions TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
GRANT SELECT ON ledger.login TO ledger_writer;
GRANT SELECT,INSERT,DELETE,UPDATE(touched) ON ledger.sessions TO ledger_writer;
`,
  `ALTER TABLE ledger.audit ADD COLUMN old_category text, ADD COLUMN new_category text;
GRANT UPDATE(category) ON ledger.events TO ledger_writer;`,
  `CREATE TABLE ledger.cancelled(owner text references ledger.owners, operation uuid, primary key(owner,operation));
ALTER TABLE ledger.cancelled ENABLE ROW LEVEL SECURITY;
CREATE POLICY bound ON ledger.cancelled TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
GRANT SELECT,INSERT ON ledger.cancelled TO ledger_writer;`,
  `ALTER TABLE ledger.events DROP CONSTRAINT events_kind_check,
 ADD CONSTRAINT supported_kind CHECK(kind IN ('purchase','refund','income','repayment','transfer','contribution','withdrawal')),
 ADD COLUMN account text NOT NULL DEFAULT 'unknown' CHECK(account IN ('unknown','card','savings','chequing')),
 ADD COLUMN pending boolean NOT NULL DEFAULT false CHECK(NOT pending OR kind='purchase'),
 ADD COLUMN related uuid, ADD FOREIGN KEY(owner,related) REFERENCES ledger.events(owner,id);
ALTER TABLE ledger.audit ADD COLUMN was_pending boolean, ADD COLUMN prior_posted date, ADD COLUMN posted_on date;
GRANT UPDATE(posted,pending) ON ledger.events TO ledger_writer;`,
  `CREATE TABLE ledger.plans(owner text references ledger.owners,rev bigint,operation uuid NOT NULL,intent text NOT NULL,body jsonb NOT NULL,primary key(owner,rev),unique(owner,operation));
ALTER TABLE ledger.plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY bound ON ledger.plans TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
GRANT SELECT,INSERT ON ledger.plans TO ledger_writer;`,
  `CREATE TABLE ledger.operations(
 owner text REFERENCES ledger.owners, operation uuid, route text NOT NULL CHECK(route IN ('transaction','plan','cancel','legacy-overlap')),
 noop_intent text, noop_rev bigint, PRIMARY KEY(owner,operation));
INSERT INTO ledger.operations(owner,operation,route)
 SELECT owner,operation,CASE WHEN count(*)>1 THEN 'legacy-overlap' ELSE min(route) END FROM (
 SELECT owner,operation,'transaction' AS route FROM ledger.receipts
 UNION ALL SELECT owner,operation,'plan' FROM ledger.plans
 UNION ALL SELECT owner,operation,'cancel' FROM ledger.cancelled
 ) old GROUP BY owner,operation;
ALTER TABLE ledger.operations ENABLE ROW LEVEL SECURITY;
CREATE POLICY bound ON ledger.operations TO ledger_writer USING(owner=current_user) WITH CHECK(owner=current_user);
GRANT SELECT,INSERT ON ledger.operations TO ledger_writer;`,
  `ALTER TABLE ledger.events ADD COLUMN category_id uuid;
ALTER TABLE ledger.audit ADD COLUMN old_category_id uuid, ADD COLUMN new_category_id uuid;
GRANT UPDATE(category_id) ON ledger.events TO ledger_writer;
WITH candidates AS (
 SELECT p.owner,m.key AS period, lower(line->>'name') AS label,min(line->>'id')::uuid AS identity
 FROM ledger.plans p CROSS JOIN LATERAL jsonb_each(p.body->'months') m
 CROSS JOIN LATERAL jsonb_array_elements(m.value->'budget'->'lines') line
 GROUP BY p.owner,m.key,lower(line->>'name') HAVING count(DISTINCT line->>'id')=1
)
UPDATE ledger.events e SET category_id=c.identity FROM candidates c
 WHERE c.owner=e.owner AND c.period=to_char(e.effective,'YYYY-MM') AND c.label=lower(e.category);`,
  intakeMigration,
  deliveryMigration,
  deliveryPolicyMigration,
  receiptIntegrityMigration,
  documentResultsMigration,
  sourceDisposalMigration,
  batchActionsMigration,
];
const hashes = steps.map((sql) =>
  createHash("sha256").update(sql).digest("hex"),
);

/** Reject missing, extra or modified migration steps before using persisted data. */
export async function checkSchema(
  db: pg.ClientBase | pg.Pool,
  expected = steps.length,
) {
  const { rows } = await db.query(
    "select version,digest from ledger.migrations order by version",
  );
  if (
    rows.length !== expected ||
    rows.some((r, i) => r.version !== i + 1 || r.digest !== hashes[i])
  )
    throw Error("Incompatible schema");
}

/** Serialize upgrades and commit only after verifying the target history. */
export async function migrate(db: pg.Client, target = steps.length) {
  if (!Number.isInteger(target) || target < 1 || target > steps.length)
    throw Error("Invalid target");
  await db.query("BEGIN");
  try {
    await db.query("select pg_advisory_xact_lock(472013)");
    const fresh = (
      await db.query("select to_regnamespace('ledger') is null as fresh")
    ).rows[0].fresh;
    const count = fresh
      ? 0
      : (await db.query("select count(*)::int as n from ledger.migrations"))
          .rows[0].n;
    if (!fresh) {
      if (count < 1 || count > target) throw Error("Incompatible schema");
      await checkSchema(db, count);
    }
    for (let i = count; i < target; i++) {
      await db.query(steps[i]!);
      await db.query(
        "insert into ledger.migrations(version,digest) values($1,$2)",
        [i + 1, hashes[i]],
      );
    }
    await checkSchema(db, target);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
}

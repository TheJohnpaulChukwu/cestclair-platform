import type pg from "pg";
import {
  createPool,
  closePool,
} from "../../src/infrastructure/database/connection.manager.js";
import { withCluster } from "../infrastructure/database/cluster.js";
import { migrate } from "../../src/infrastructure/database/schema.migrations.js";
export const ownerId = "fixture_diner_one";
export const otherOwnerId = "fixture_diner_two";
export async function withIsolatedLedger(
  run: (admin: pg.Client, connect: (role?: string) => pg.Pool) => Promise<void>,
  install = true,
) {
  await withCluster(async (admin) => {
    const {
      rows: [{ host }],
    } = await admin.query(
      "select current_setting('unix_socket_directories') as host",
    );
    const pools: pg.Pool[] = [];
    function connect(role = ownerId) {
      const pool = createPool({
        host,
        port: 5432,
        user: role,
        database: "cestclair_test",
        ssl: false,
      });
      pools.push(pool);
      return pool;
    }
    try {
      await admin.query(`CREATE ROLE ledger_writer NOLOGIN;
 CREATE ROLE ledger_migrator NOLOGIN;
 CREATE ROLE fixture_diner_one LOGIN IN ROLE ledger_writer;
 CREATE ROLE fixture_diner_two LOGIN IN ROLE ledger_writer;
 REVOKE CREATE,TEMP ON DATABASE cestclair_test FROM PUBLIC;
 GRANT CREATE ON DATABASE cestclair_test TO ledger_migrator;
 SET ROLE ledger_migrator`);
      if (install) {
        await migrate(admin);
        await admin.query("insert into ledger.owners(owner) values ($1),($2)", [
          ownerId,
          otherOwnerId,
        ]);
        await admin.query("reset role");
      }
      await run(admin, connect);
    } finally {
      await Promise.all(pools.map(closePool));
    }
  });
}
export function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

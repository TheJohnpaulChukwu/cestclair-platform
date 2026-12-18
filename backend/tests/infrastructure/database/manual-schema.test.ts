import { expect, test } from "vitest";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../../support/ledger-test-environment.js";
import {
  checkSchema,
  migrate,
  digest,
} from "../../../src/infrastructure/database/schema.migrations.js";
test("migration is explicit, pinned and refuses altered or incompatible history", async () => {
  await withIsolatedLedger(async (admin) => {
    await expect(checkSchema(admin)).rejects.toThrow();
    await migrate(admin);
    await admin.query("insert into ledger.owners(owner) values ($1),($2)", [
      ownerId,
      otherOwnerId,
    ]);
    await migrate(admin);
    expect((await admin.query("select l,r from ledger.owners")).rows).toEqual([
      { l: "0", r: "0" },
      { l: "0", r: "0" },
    ]);
    expect(
      (
        await admin.query(
          "select version,digest from ledger.migrations where version=1",
        )
      ).rows,
    ).toEqual([{ version: 1, digest }]);
    await admin.query(
      "update ledger.migrations set digest='changed' where version=1",
    );
    await expect(migrate(admin)).rejects.toThrow("schema");
    await admin.query(
      "update ledger.migrations set digest=$1,version=99 where version=1",
      [digest],
    );
    await expect(checkSchema(admin)).rejects.toThrow("schema");
  }, false);
}, 30000);
test("runtime roles have isolated reads and cannot migrate or rewrite history", async () => {
  await withIsolatedLedger(async (admin, connect) => {
    const identity = (
      await admin.query(
        "select current_setting('server_version_num') as version, inet_server_addr() is null as socket, current_database() as db, md5(system_identifier::text) as cluster from pg_control_system()",
      )
    ).rows[0];
    expect(identity).toMatchObject({
      version: expect.stringMatching(/^17/),
      socket: true,
      db: "cestclair_test",
    });
    console.info("DB-1", identity, digest);
    const pool = connect();
    await checkSchema(pool);
    expect((await pool.query("select owner from ledger.owners")).rows).toEqual([
      { owner: ownerId },
    ]);
    for (const sql of [
      "create table ledger.extra(id int)",
      "update ledger.migrations set version=2",
      "delete from ledger.audit",
      "update ledger.audit set reason=null",
      "truncate ledger.audit",
      "delete from ledger.receipts",
      "update ledger.receipts set intent='other'",
      "delete from ledger.events",
      "set role ledger_migrator",
    ]) {
      await expect(pool.query(sql)).rejects.toMatchObject({ code: "42501" });
    }
    expect(
      (
        await pool.query("update ledger.owners set l=42 where owner=$1", [
          otherOwnerId,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (await admin.query("select count(*) from ledger.owners")).rows[0].count,
    ).toBe("2");
  });
}, 30000);

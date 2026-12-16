import { expect, test } from "vitest";
import { isolated, principal, other } from "./manual-fixture.js";
import { migrate, checkSchema } from "../backend/src/schema.js";
import { Ledger } from "../backend/src/ledger.js";
import { randomUUID } from "node:crypto";
test("upgrade preserves legacy purchase and recovers receipts only for the same owner", async () => {
  await isolated(async (admin, connect) => {
    await migrate(admin, 1);
    await admin.query("insert into ledger.owners(owner) values($1),($2)", [
      principal,
      other,
    ]);
    await admin.query(
      "insert into ledger.events(owner,id,effective,merchant,category,cents,rev) values($1,$2,'2026-12-31','Cafe','Dining',2000,1)",
      [principal, randomUUID()],
    );
    await expect(checkSchema(admin)).rejects.toThrow();
    await migrate(admin);
    await admin.query("reset role");
    const pool = connect(),
      ledger = new Ledger(pool, principal);
    expect((await ledger.read()).total).toBe(2000);
    const key = randomUUID();
    const receipt = await ledger.write({
      action: "add",
      key,
      merchant: "Shop",
      date: "2026-12-31",
      currency: "CAD",
      category: "Home",
      cents: 123,
    });
    expect(await new Ledger(connect(), principal).receipt(key)).toEqual(
      receipt,
    );
    expect(await new Ledger(connect(other), other).receipt(key)).toBeNull();
    await expect(ledger.receipt("bad")).rejects.toThrow("invalid");
  }, false);
}, 30000);

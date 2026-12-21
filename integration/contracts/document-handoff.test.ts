import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { expect, test } from "vitest";
import { createApp } from "../../backend/src/app.js";
import { LedgerService } from "../../backend/src/ledger/ledger.service.js";
import { seedFinancialWorkspace } from "../../backend/tests/support/financial-workspace.seed.js";
import {
  ownerId,
  withIsolatedLedger,
} from "../../backend/tests/support/ledger-test-environment.js";
import { postgresResultQueue } from "../../backend/src/job-processing/postgres-result-queue.adapter.js";
import { consumeNext } from "../../backend/src/job-processing/result-consumer.service.js";

/** Compare complete seeded financial records without printing their contents. */
async function financialDigest(db: pg.Client) {
  const snapshot = await db.query(`select
 (select json_agg(o order by owner) from ledger.owners o) owners,
 (select json_agg(e order by id) from ledger.events e) events,
 (select json_agg(a order by operation) from ledger.audit a) audit,
 (select json_agg(r order by operation) from ledger.receipts r) receipts,
 (select json_agg(p order by rev) from ledger.plans p) plans`);
  return createHash("sha256")
    .update(JSON.stringify(snapshot.rows))
    .digest("hex");
}

test(
  "five frozen PDFs yield four independent drafts, a visible gap and one safe refusal without financial changes",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-handoff-"));
      const pool = connect(),
        origin = "https://localhost",
        token = "f".repeat(64);
      const app = createApp({ pool, owner: ownerId, origin }, root);
      try {
        await seedFinancialWorkspace(new LedgerService(pool, ownerId));
        const before = await financialDigest(admin);
        await admin.query(`create role manager login; grant usage on schema delivery to manager;
 grant execute on all functions in schema delivery to manager;
 insert into delivery.worker_owners values('manager','${ownerId}')`);
        await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
          ownerId,
          createHash("sha256").update(token).digest("hex"),
          Date.now(),
        ]);
        const headers = { origin, cookie: "__Host-cc=" + token };
        const files = await Promise.all(
          ["chequing", "encrypted", "missing", "card", "chequing"].map((name) =>
            readFile("intelligence/tests/corpus/v1/" + name + ".pdf"),
          ),
        );
        const slots = files.map((file) => ({
          key: randomUUID(),
          size: file.length,
          format: "pdf",
        }));
        const reservation = await app.inject({
          url: "/api/v1/imports",
          method: "POST",
          headers,
          payload: { key: randomUUID(), slots },
        });
        expect(reservation.statusCode).toBe(202);
        const url = "/api/v1/imports/" + reservation.json().id;
        for (const [index, file] of files.entries()) {
          const response = await app.inject({
            method: "POST",
            url: url + "/documents/" + slots[index]!.key,
            headers: {
              ...headers,
              "content-type": "multipart/form-data; boundary=fixture",
            },
            payload: Buffer.concat([
              Buffer.from(
                '--fixture\r\nContent-Disposition: form-data; name="file"; filename="fixture.pdf"\r\nContent-Type: application/pdf\r\n\r\n',
              ),
              file,
              Buffer.from("\r\n--fixture--\r\n"),
            ]),
          });
          expect(response.statusCode).toBe(202);
        }
        const host = (
          await admin.query(
            "select current_setting('unix_socket_directories') as host",
          )
        ).rows[0].host;
        const worker = spawnSync(
          "uv",
          [
            "run",
            "--directory",
            "intelligence",
            "--group",
            "pdf",
            "--locked",
            "--no-build",
            "python",
            "-B",
            "-m",
            "tests.messaging.pdf_peer",
            host,
            join(root, createHash("sha256").update(ownerId).digest("hex")),
          ],
          { env: { ...process.env, PYTHONPATH: "src" }, timeout: 12000 },
        );
        expect(worker.status).toBe(0);
        expect(worker.stdout.length + worker.stderr.length).toBe(0);
        const queue = postgresResultQueue(pool);
        for (let i = 0; i < slots.length; i++)
          expect(await consumeNext(queue)).not.toBeNull();
        expect(await consumeNext(queue)).toBeNull();
        const progress = await app.inject({ url, headers });
        expect(progress.json().slots).toMatchObject([
          { status: "published" },
          { status: "failed", failure: "encrypted" },
          { status: "published" },
          { status: "published" },
          { status: "published" },
        ]);
        const drafts = await pool.query(
          `select slot,jsonb_array_length(evidence->'rows') as count,evidence->'gaps' gaps
 from ledger.import_drafts order by array_position($1::uuid[],slot)`,
          [slots.map((s) => s.key)],
        );
        expect(drafts.rows.map((r) => [r.count, r.gaps])).toEqual([
          [6, []],
          [4, [2]],
          [3, []],
          [6, []],
        ]);
        expect(
          (
            await pool.query(
              "select count(*)::int as replies from ledger.import_jobs where reply is not null",
            )
          ).rows[0].replies,
        ).toBe(0);
        expect(await financialDigest(admin)).toBe(before);
      } finally {
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  20000,
);

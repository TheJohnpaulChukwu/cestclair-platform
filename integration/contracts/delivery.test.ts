import { closePool } from "../../backend/src/infrastructure/database/connection.manager.js";
import { postgresResultQueue } from "../../backend/src/job-processing/postgres-result-queue.adapter.js";
import { test, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  withIsolatedLedger,
  ownerId,
} from "../../backend/tests/support/ledger-test-environment.js";
import { createApp } from "../../backend/src/app.js";
import { consumeNext } from "../../backend/src/job-processing/result-consumer.service.js";

test.each(["recovered", "exhausted"])(
  "stopped API and changed source on successive worker restarts · %s",
  (outcome) =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "delivery-")),
        pool = connect();
      const origin = "https://localhost",
        token = "b".repeat(64),
        headers = { origin, cookie: "__Host-cc=" + token };
      const ctx = { origin, pool, owner: ownerId };
      let app = createApp(ctx, root);
      try {
        await admin.query(
          `create role manager login; grant usage on schema delivery to manager; grant execute on all functions in schema delivery to manager;
 insert into delivery.worker_owners values('manager','${ownerId}')`,
        );
        await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
          ownerId,
          createHash("sha256").update(token).digest("hex"),
          Date.now(),
        ]);
        const url = "/api/v1/imports",
          key = randomUUID();
        const batch = await app.inject({
          url,
          method: "POST",
          headers,
          payload: {
            key: randomUUID(),
            slots: [{ key, format: "pdf", size: 5 }],
          },
        });
        expect(batch.statusCode).toBe(202);
        const upload = await app.inject({
          url: url + "/" + batch.json().id + "/documents/" + key,
          method: "POST",
          headers: {
            ...headers,
            "content-type": "multipart/form-data; boundary=test",
          },
          payload: Buffer.from(
            '--test\r\nContent-Disposition: form-data; name="file"; filename="dummy.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-\r\n--test--\r\n',
          ),
        });
        expect(upload.statusCode).toBe(202);
        await app.close();
        await closePool(pool);
        const {
          rows: [{ host }],
        } = await admin.query(
          "select current_setting('unix_socket_directories') as host",
        );
        const isolatedDecoder = process.env.CC_TEST_PODMAN === "1";
        const directory = join(
          root,
          createHash("sha256").update(ownerId).digest("hex"),
        );
        const runWorker = () => {
          const child = spawnSync(
            "uv",
            [
              "run",
              "--directory",
              "intelligence",
              "--locked",
              "--no-build",
              "python",
              "-B",
              "-m",
              "tests.messaging.delivery_peer",
              host,
              directory,
              isolatedDecoder ? "podman" : "record",
            ],
            {
              env: { ...process.env, PYTHONPATH: "src" },
              timeout: isolatedDecoder ? 15000 : 10000,
              encoding: "utf8",
            },
          );
          expect(child.status, child.stderr).toBe(0);
        };
        const keyRow = await admin.query(
          "select storage_key from ledger.import_jobs",
        );
        const sourcePath = join(directory, keyRow.rows[0].storage_key);
        const consumer = connect();
        for (const [index, content] of [
          "%PDF!",
          "%PD",
          outcome === "recovered" ? "%PDF-" : "%PDF!",
        ].entries()) {
          await writeFile(sourcePath, content);
          // Advance retry eligibility without changing the receipt or expiry.
          await admin.query("update ledger.import_jobs set available_at=0");
          runWorker();
          if (content !== "%PDF-") {
            expect(
              (
                await admin.query(
                  "select status,tries,reply from ledger.import_jobs",
                )
              ).rows,
            ).toEqual([
              {
                status: index === 2 ? "failed" : "queued",
                tries: index + 1,
                reply: null,
              },
            ]);
            expect(await consumeNext(postgresResultQueue(consumer))).toBeNull();
          }
        }
        if (outcome === "exhausted") return;
        expect(
          (await admin.query("select status from ledger.import_jobs")).rows,
        ).toEqual([{ status: "ready" }]);
        const evidence = await admin.query(
          "select convert_from(reply,'utf8')::json->>'engine' as engine from ledger.import_jobs",
        );
        expect(evidence.rows).toEqual([
          { engine: isolatedDecoder ? "isolated" : "dummy" },
        ]);
        const restarted = connect();
        app = createApp({ ...ctx, pool: restarted }, root);
        await app.ready();
        expect(await consumeNext(postgresResultQueue(restarted))).toEqual({
          job: upload.json().job,
          status: "published",
        });
        expect(await consumeNext(postgresResultQueue(restarted))).toBeNull();
        expect(
          (await restarted.query("select status from ledger.import_jobs")).rows,
        ).toEqual([{ status: "published" }]);
        expect(
          (await restarted.query("select * from ledger.events")).rowCount,
        ).toBe(0);
      } finally {
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  20000,
);

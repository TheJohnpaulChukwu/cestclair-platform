import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, expect } from "vitest";
import { createApp } from "../../src/app.js";
import { localStorage } from "../../src/infrastructure/storage/local-storage.adapter.js";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";
import { consumeNext } from "../../src/job-processing/result-consumer.service.js";
import { postgresResultQueue } from "../../src/job-processing/postgres-result-queue.adapter.js";
import { result } from "../extraction/extraction-frame.fixtures.js";
import {
  closeSourceReview,
  inspectOriginal,
  reconcileSources,
} from "../../src/document-intake/source-lifecycle.service.js";

const origin = "https://localhost",
  token = "a".repeat(64);
const foreignToken = "b".repeat(64);
const foreignHeaders = { origin, cookie: "__Host-cc=" + foreignToken };
const headers = { origin, cookie: "__Host-cc=" + token };
const digest = createHash("sha256").update(token).digest("hex");

test(
  "inspect verified originals, close review and retry deletion without losing acknowledged drafts",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-lifecycle-"));
      let now = Date.now();
      const pool = connect(),
        ctx = { origin, owner: ownerId, pool, clock: () => now };
      const storage = await localStorage(root, ownerId);
      const dir = join(
        root,
        createHash("sha256").update(ownerId).digest("hex"),
      );
      let app = createApp(ctx, root);
      const other = createApp(
        { ...ctx, owner: otherOwnerId, pool: connect(otherOwnerId) },
        root,
      );
      const refresh = () =>
        admin.query("update ledger.sessions set issued=$1,touched=$1", [now]);
      try {
        await admin.query(
          "insert into ledger.sessions values($1,$3,$4,$4),($2,$5,$4,$4)",
          [
            ownerId,
            otherOwnerId,
            digest,
            now,
            createHash("sha256").update(foreignToken).digest("hex"),
          ],
        );
        const slots = Array.from({ length: 7 }, () => ({
          key: randomUUID(),
          format: "pdf",
          size: 5,
        }));
        const batch = (
          await app.inject({
            url: "/api/v1/imports",
            method: "POST",
            headers,
            payload: { key: randomUUID(), slots },
          })
        ).json().id;
        const path = (index: number) =>
          "/api/v1/imports/" +
          batch +
          "/documents/" +
          slots[index]!.key +
          "/original";
        const get = (index: number) =>
          app.inject({ url: path(index), headers });
        const discard = (index: number) =>
          app.inject({ url: path(index), headers, method: "DELETE" });
        const keys: string[] = [];
        for (const [i, item] of slots.entries()) {
          const upload = await app.inject({
            url: path(i).replace("/original", ""),
            method: "POST",
            headers: {
              ...headers,
              "content-type": "multipart/form-data; boundary=test",
            },
            payload: Buffer.from(
              '--test\r\nContent-Disposition: form-data; name="file"; filename="private.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-\r\n--test--\r\n',
            ),
          });
          expect(upload.statusCode).toBe(202);
          const job = upload.json().job;
          const attempt = randomUUID();
          const frame = Buffer.from(
            JSON.stringify({
              ...result,
              job: job.replaceAll("-", ""),
              source: item.key.replaceAll("-", ""),
              attempt: attempt.replaceAll("-", ""),
            }),
          );
          const row = await admin.query(
            "update ledger.import_jobs set status=$2,attempt=$3,reply=$4 where job=$1 returning storage_key",
            [job, i < 5 ? "ready" : "leased", attempt, i < 5 ? frame : null],
          );
          keys.push(row.rows[0].storage_key);
          if (i < 5)
            expect((await consumeNext(postgresResultQueue(pool)))?.status).toBe(
              "published",
            );
        }
        await app.close();
        app = createApp(ctx, root);
        const inspected = await get(0);
        expect(inspected.statusCode).toBe(200);
        expect(inspected.body).toBe("%PDF-");
        expect(inspected.headers).toMatchObject({
          "cache-control": "no-store",
          "content-type": "application/octet-stream",
          "x-content-type-options": "nosniff",
        });
        expect((await app.inject({ url: path(0) })).statusCode).toBe(401);
        expect(
          (await other.inject({ url: path(0), headers: foreignHeaders }))
            .statusCode,
        ).toBe(404);
        expect(
          (
            await other.inject({
              url: path(0),
              headers: foreignHeaders,
              method: "DELETE",
            })
          ).statusCode,
        ).toBe(404);
        expect(
          (
            await app.inject({
              url: path(0),
              headers: { cookie: headers.cookie },
              method: "DELETE",
            })
          ).statusCode,
        ).toBe(403);
        expect((await get(5)).statusCode).toBe(404);
        expect((await discard(5)).statusCode).toBe(404);
        await writeFile(join(dir, keys[0]!), "%PD");
        expect((await get(0)).statusCode).toBe(404);
        await writeFile(join(dir, keys[0]!), "%PDF!");
        expect((await get(0)).statusCode).toBe(404);
        expect((await discard(0)).statusCode).toBe(204);
        expect((await discard(0)).statusCode).toBe(204);
        expect(await storage.keys()).not.toContain(keys[0]);
        const broken = {
          ...storage,
          async remove() {
            throw Error("private path");
          },
        };
        await closeSourceReview(ctx, broken, batch, slots[1]!.key, digest);
        expect((await get(1)).statusCode).toBe(404);
        expect(await storage.keys()).toContain(keys[1]);
        await storage.remove(keys[2]!);
        await storage.remove(keys[5]!);
        await app.close();
        app = createApp(ctx, root);
        await app.ready();
        expect(await storage.keys()).not.toContain(keys[1]);
        expect((await get(2)).statusCode).toBe(404);
        expect((await get(3)).statusCode).toBe(200);
        expect(
          (
            await pool.query(
              "select status from ledger.import_jobs where slot=$1",
              [slots[5]!.key],
            )
          ).rows[0].status,
        ).toBe("failed");
        // Cross the exact retention boundary while reading a verified snapshot.
        const deadline = now + 604800000;
        now = deadline - 1;
        await refresh();
        await expect(
          inspectOriginal(
            ctx,
            {
              ...storage,
              async readVerified(key, size, hash) {
                const bytes = await storage.readVerified(key, size, hash);
                now = deadline;
                return bytes;
              },
            },
            batch,
            slots[3]!.key,
            digest,
          ),
        ).rejects.toThrow("missing");
        expect(now).toBe(deadline);
        await refresh();
        expect((await get(3)).statusCode).toBe(404);
        expect(await reconcileSources(ctx, broken)).toEqual({
          pendingDeletes: 3,
        });
        expect((await get(4)).statusCode).toBe(404);
        expect(
          (
            await pool.query(
              "select status from ledger.import_jobs where slot=$1",
              [slots[6]!.key],
            )
          ).rows[0].status,
        ).toBe("failed");
        expect(await reconcileSources(ctx, storage)).toEqual({
          pendingDeletes: 0,
        });
        expect(await storage.keys()).toEqual([]);
        expect(
          (await pool.query("select * from ledger.import_drafts")).rowCount,
        ).toBe(5);
        expect((await pool.query("select * from ledger.events")).rowCount).toBe(
          0,
        );
      } finally {
        await app.close();
        await other.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  15000,
);

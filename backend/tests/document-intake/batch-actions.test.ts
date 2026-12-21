import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "vitest";
import { createApp } from "../../src/app.js";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";

test("replace a failed slot, replay safely and cancel remaining work without changing successful receipts", () =>
  withIsolatedLedger(async (admin, connect) => {
    const root = await mkdtemp(join(tmpdir(), "cc-actions-"));
    const origin = "https://localhost",
      token = "a".repeat(64),
      headers = { origin, cookie: "__Host-cc=" + token };
    const app = createApp({ owner: ownerId, pool: connect(), origin }, root);
    try {
      await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        ownerId,
        createHash("sha256").update(token).digest("hex"),
        Date.now(),
      ]);
      expect(
        (await app.inject({ url: "/api/v1/transactions", headers })).headers[
          "x-document-intake"
        ],
      ).toBe("enabled");
      const url = "/api/v1/imports",
        slots = Array.from({ length: 3 }, () => ({
          key: randomUUID(),
          size: 5,
          format: "pdf",
        }));
      const post = (url: string, payload: object) =>
        app.inject({ url, headers, method: "POST", payload });
      const manifest = { key: randomUUID(), slots };
      const batch = (await post(url, manifest)).json();
      const path = url + "/" + batch.id;
      const get = async () => (await app.inject({ url: path, headers })).json();
      const upload = (key: string) =>
        app.inject({
          url: path + "/documents/" + key,
          method: "POST",
          headers: {
            ...headers,
            "content-type": "multipart/form-data; boundary=test",
          },
          payload: Buffer.from(
            '--test\r\nContent-Disposition: form-data; name="file"; filename="private.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-\r\n--test--\r\n',
          ),
        });
      for (const slot of slots)
        expect((await upload(slot.key)).statusCode).toBe(202);
      const waiting = await get();
      expect(waiting.slots[0].status).toBe("queued");
      await admin.query(
        "update ledger.import_jobs set status='ready',attempt=gen_random_uuid(),reply='x' where slot=$1",
        [slots[0]!.key],
      );
      await admin.query(
        "update ledger.import_jobs set status='published' where slot=$1",
        [slots[0]!.key],
      );
      await admin.query(
        "update ledger.import_jobs set status='failed',failure_code='unreadable' where slot=$1",
        [slots[1]!.key],
      );
      const progress = await get();
      expect(progress.slots[1]).toMatchObject({
        status: "failed",
        failure: "unreadable",
      });
      const change = {
        key: randomUUID(),
        revision: progress.revision,
        replacement: { key: randomUUID(), size: 5, format: "pdf" },
      };
      const retry = path + "/documents/" + slots[1]!.key + "/retry";
      expect(
        (await post(retry, { ...change, revision: waiting.revision }))
          .statusCode,
      ).toBe(409);
      expect(
        (await post(path + "/documents/" + slots[0]!.key + "/retry", change))
          .statusCode,
      ).toBe(409);
      expect((await post(retry, change)).statusCode).toBe(200);
      expect((await post(retry, change)).statusCode).toBe(200);
      expect(
        (
          await post(retry, {
            ...change,
            replacement: { ...change.replacement, size: 6 },
          })
        ).statusCode,
      ).toBe(409);
      expect((await post(url, manifest)).json()).toEqual(batch);
      const replaced = await get();
      expect(replaced).toMatchObject({
        received: 2,
        safeToClose: false,
        expires: batch.expires,
      });
      expect(replaced.revision).toBeGreaterThan(progress.revision);
      expect(replaced.slots[1].key).toBe(change.replacement.key);
      expect((await upload(slots[1]!.key)).statusCode).toBe(404);
      const cancel = { key: randomUUID(), revision: replaced.revision };
      for (let i = 0; i < 2; i++)
        expect((await post(path + "/cancel", cancel)).statusCode).toBe(200);
      expect((await upload(change.replacement.key)).statusCode).toBe(409);
      const final = await get();
      expect(final.cancelled).toBe(true);
      expect(final.slots[0].status).toBe("published");
      expect(final.slots[2].status).toBe("cancelled");
      expect(JSON.stringify(final)).not.toContain("private.pdf");
    } finally {
      await app.close();
      await rm(root, { recursive: true, force: true });
    }
  }));

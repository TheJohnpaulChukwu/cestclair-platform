import { test, expect } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/app.js";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";

const origin = "https://localhost",
  url = "/api/v1/imports";
const token = "a".repeat(64);
const headers = { origin, cookie: "__Host-cc=" + token };
const text = Buffer.from("2026-12-17   Fictional store   -12.00 CAD");
function form(bytes: Buffer, type = "text/plain") {
  return Buffer.concat([
    Buffer.from(
      '--sample\r\nContent-Disposition: form-data; name="file"; filename="../../private"\r\nContent-Type: ' +
        type +
        "\r\n\r\n",
    ),
    bytes,
    Buffer.from("\r\n--sample--\r\n"),
  ]);
}
test(
  "six receipts survive interruption, whole-set replay and selective recovery",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-intake-"));
      const pool = connect();
      let now = Date.now();
      await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        ownerId,
        createHash("sha256").update(token).digest("hex"),
        now,
      ]);
      const ctx = { pool, origin, owner: ownerId, clock: () => now };
      const app = createApp(ctx, root);
      const manifest = {
        key: randomUUID(),
        slots: Array.from({ length: 10 }, () => ({
          key: randomUUID(),
          format: "text",
          size: text.length,
        })),
      };
      const post = (payload: object) =>
        app.inject({ url, method: "POST", headers, payload });
      try {
        const start = await post(manifest);
        expect(start.statusCode).toBe(202);
        const batch = start.json();
        expect(batch).toMatchObject({ received: 0, safeToClose: false });
        const path = url + "/" + batch.id;
        const upload = (i: number, data = text, type = "text/plain") =>
          app.inject({
            method: "POST",
            url: path + "/documents/" + manifest.slots[i]!.key,
            headers: {
              ...headers,
              "content-type": "multipart/form-data; boundary=sample",
            },
            payload: form(data, type),
          });
        for (let i = 0; i < 6; i++)
          expect((await upload(i)).statusCode).toBe(202);
        expect((await upload(6, text.subarray(0, 3))).statusCode).toBe(422);
        expect((await app.inject({ url: path, headers })).json()).toMatchObject(
          { received: 6, safeToClose: false },
        );
        expect((await post(manifest)).json()).toEqual(batch);
        const replies = await Promise.all([upload(6), upload(6)]);
        expect(replies.map((r) => r.statusCode)).toEqual([202, 202]);
        expect(replies[0]!.json()).toEqual(replies[1]!.json());
        for (let i = 0; i < 10; i++)
          expect((await upload(i)).statusCode).toBe(202);
        expect(
          (await upload(0, Buffer.alloc(text.length, 65))).statusCode,
        ).toBe(409);
        expect((await upload(0, text, "image/png")).statusCode).toBe(422);
        expect(
          (await upload(0, Buffer.alloc(text.length + 1, 65))).statusCode,
        ).toBe(413);
        expect(
          (await post({ ...manifest, owner: otherOwnerId })).statusCode,
        ).toBe(422);
        expect(
          (await post({ ...manifest, slots: manifest.slots.slice(1) }))
            .statusCode,
        ).toBe(409);
        expect((await app.inject({ url: path, headers })).json()).toMatchObject(
          { received: 10, safeToClose: true },
        );
        expect(
          (await pool.query("select * from ledger.import_jobs")).rowCount,
        ).toBe(10);
        expect(
          (
            await connect(otherOwnerId).query(
              "select * from ledger.import_jobs",
            )
          ).rowCount,
        ).toBe(0);
        expect((await pool.query("select * from ledger.events")).rowCount).toBe(
          0,
        );
        const [ownerDir] = await readdir(root);
        const dir = join(root, ownerDir!);
        const files = await readdir(dir);
        expect(files).toHaveLength(10);
        expect(await readFile(join(dir, files[0]!))).toEqual(text);
        now += 29 * 60000;
        expect((await app.inject({ url, headers })).statusCode).toBe(200);
        now += 60000;
        expect((await app.inject({ url: path, headers })).statusCode).toBe(401);
      } finally {
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  30000,
);

test(
  "only one matching complete multipart file may reach a job",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-types-"));
      const pool = connect();
      const now = Date.now();
      await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        ownerId,
        createHash("sha256").update(token).digest("hex"),
        now,
      ]);
      const ctx = { pool, origin, owner: ownerId };
      const app = createApp(ctx, root);
      const plain = createApp(ctx);
      const slots = ["pdf", "jpeg", "png", "text"].map((format) => ({
        format,
        size: 21000,
        key: randomUUID(),
      }));
      const payload = { key: randomUUID(), slots };
      const mime = ["application/pdf", "image/jpeg", "image/png", "text/plain"];
      const valid = ["255044462d", "ffd8ff", "89504e470d0a1a0a", "41"].map(
        (hex) => {
          const bytes = Buffer.alloc(21000, 65);
          Buffer.from(hex, "hex").copy(bytes);
          return bytes;
        },
      );
      try {
        expect(
          (await plain.inject({ url, method: "POST", payload, headers }))
            .statusCode,
        ).toBe(404);
        expect(
          (
            await app.inject({
              url,
              method: "POST",
              payload,
              headers: { ...headers, origin: "https://another.invalid" },
            })
          ).statusCode,
        ).toBe(403);
        expect(
          (await app.inject({ url, method: "POST", payload })).statusCode,
        ).toBe(403);
        expect(
          (
            await app.inject({
              url,
              method: "POST",
              payload,
              headers: { origin },
            })
          ).statusCode,
        ).toBe(401);
        const batch = (
          await app.inject({ url, method: "POST", payload, headers })
        ).json();
        const path = url + "/" + batch.id;
        const send = (
          i: number,
          body: Buffer,
          content = "multipart/form-data; boundary=sample",
          slot = slots[i]!.key,
        ) =>
          app.inject({
            method: "POST",
            url: path + "/documents/" + slot,
            headers: { ...headers, "content-type": content },
            payload: body,
          });
        const data = form(valid[0]!, mime[0]);
        expect((await send(0, data, undefined, randomUUID())).statusCode).toBe(
          404,
        );
        expect(
          (await send(0, data, "multipart/form-data; invalid")).statusCode,
        ).toBe(422);
        expect((await send(0, text, "text/plain")).statusCode).toBe(422);
        expect((await send(0, Buffer.alloc(31000))).statusCode).toBe(413);
        expect((await send(0, Buffer.from("--sample--\r\n"))).statusCode).toBe(
          422,
        );
        expect((await send(0, data.subarray(0, -9))).statusCode).toBe(422);
        expect(
          (await send(0, Buffer.concat([data.subarray(0, -12), form(text)])))
            .statusCode,
        ).toBe(422);
        expect((await send(3, form(Buffer.alloc(21000, 255)))).statusCode).toBe(
          422,
        );
        expect((await send(0, form(valid[1]!, mime[0]))).statusCode).toBe(422);
        expect((await app.inject({ url: path, headers })).json().received).toBe(
          0,
        );
        expect(
          (await app.inject({ url: url + "/" + randomUUID(), headers }))
            .statusCode,
        ).toBe(404);
        await admin.query(
          "alter table ledger.import_jobs add constraint simulate_abort check(false)",
        );
        expect((await send(0, data)).statusCode).toBe(503);
        expect((await app.inject({ url: path, headers })).json().received).toBe(
          0,
        );
        await admin.query(
          "alter table ledger.import_jobs drop constraint simulate_abort",
        );
        for (let i = 0; i < 4; i++)
          expect((await send(i, form(valid[i]!, mime[i]))).statusCode).toBe(
            202,
          );
        expect(
          (
            await app.inject({
              method: "POST",
              url: "/api/v1/transactions",
              headers,
              payload: { notes: "a".repeat(17000) },
            })
          ).statusCode,
        ).toBe(413);
        const dir = join(root, (await readdir(root))[0]!);
        expect(await readdir(dir)).toHaveLength(5);
        const restarted = createApp(ctx, root);
        try {
          await restarted.ready();
          expect(await readdir(dir)).toHaveLength(4);
          expect(
            (await restarted.inject({ url: path, headers })).json().safeToClose,
          ).toBe(true);
        } finally {
          await restarted.close();
        }
      } finally {
        await plain.close();
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  15000,
);

test(
  "logout while a transfer is paused blocks the final receipt",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-logout-"));
      const pool = connect();
      await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        ownerId,
        createHash("sha256").update(token).digest("hex"),
        Date.now(),
      ]);
      const app = createApp({ pool, origin, owner: ownerId }, root);
      const key = randomUUID();
      try {
        const batch = (
          await app.inject({
            url,
            headers,
            method: "POST",
            payload: {
              key: randomUUID(),
              slots: [{ key, format: "text", size: text.length }],
            },
          })
        ).json();
        const body = form(text);
        const { Readable } = await import("node:stream");
        async function* interrupted() {
          yield body.subarray(0, -15);
          await admin.query("delete from ledger.sessions where owner=$1", [
            ownerId,
          ]);
          yield body.subarray(-15);
        }
        const result = await app.inject({
          method: "POST",
          url: url + "/" + batch.id + "/documents/" + key,
          headers: {
            ...headers,
            "content-type": "multipart/form-data; boundary=sample",
          },
          payload: Readable.from(interrupted()),
        });
        expect(result.statusCode).toBe(401);
        expect(
          (await pool.query("select * from ledger.import_jobs")).rowCount,
        ).toBe(0);
        expect(await readdir(join(root, (await readdir(root))[0]!))).toEqual(
          [],
        );
      } finally {
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  15000,
);

test(
  "the full PDF byte limit is accepted and one extra streamed byte cannot replace it",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const root = await mkdtemp(join(tmpdir(), "cc-maximum-"));
      const pool = connect();
      await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        ownerId,
        createHash("sha256").update(token).digest("hex"),
        Date.now(),
      ]);
      const app = createApp({ pool, origin, owner: ownerId }, root);
      const key = randomUUID(),
        size = 12 * 1024 * 1024;
      try {
        const batch = (
          await app.inject({
            url,
            headers,
            method: "POST",
            payload: {
              key: randomUUID(),
              slots: [{ key, format: "pdf", size }],
            },
          })
        ).json();
        const { Readable } = await import("node:stream");
        async function* chunks(length: number) {
          const body = form(Buffer.alloc(length, 65), "application/pdf");
          const index = body.indexOf("\r\n\r\n") + 4;
          body.write("%PDF-1.7", index);
          yield body.subarray(0, index + 2);
          for (let i = index + 2; i < body.length; i += 65536)
            yield body.subarray(i, i + 65536);
        }
        const send = (length: number) =>
          app.inject({
            method: "POST",
            url: url + "/" + batch.id + "/documents/" + key,
            headers: {
              ...headers,
              "content-type": "multipart/form-data; boundary=sample",
            },
            payload: Readable.from(chunks(length)),
          });
        expect((await send(size)).statusCode).toBe(202);
        expect((await send(size + 1)).statusCode).toBe(413);
        expect((await send(size + 9000)).statusCode).toBe(413);
        expect(
          (await pool.query("select bytes from ledger.import_jobs")).rows,
        ).toEqual([{ bytes: size }]);
      } finally {
        await app.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
  30000,
);

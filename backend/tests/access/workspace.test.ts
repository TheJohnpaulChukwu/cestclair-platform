import { expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { createApp } from "../../src/app.js";
import { passwordHash } from "../../src/access/password.service.js";
test(
  "two sessions share saved state, refuse stale edits, and recover history",
  async () =>
    withIsolatedLedger(async (admin, connect) => {
      const origin = "https://localhost",
        password = "a synthetic example only";
      await admin.query("insert into ledger.login values($1,$2)", [
        ownerId,
        await passwordHash(password),
      ]);
      const app = createApp({ pool: connect(), owner: ownerId, origin });
      const url = "/api/v1/transactions";
      expect((await app.inject({ url })).statusCode).toBe(401);
      async function login() {
        return (
          "__Host-cc=" +
          (
            await app.inject({
              method: "POST",
              url: "/api/v1/session",
              headers: { origin },
              payload: { password },
            })
          ).cookies[0]!.value
        );
      }
      const cookie = await login(),
        phone = await login();
      const send = (payload: Record<string, unknown>) =>
        app.inject({
          method: "POST",
          url,
          headers: { origin, cookie },
          payload,
        });
      const key = randomUUID();
      const data = {
        action: "add",
        merchant: "Cafe",
        date: "2026-12-31",
        currency: "CAD",
        category: "Dining",
        cents: 2000,
        key,
      };
      const missing = await app.inject({
        url: "/api/v1/operations/" + key,
        headers: { cookie: phone },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ code: "missing" });
      const { id } = (await send(data)).json();
      expect(
        (
          await app.inject({
            url: "/api/v1/operations/" + key,
            headers: { cookie: phone },
          })
        ).json().id,
      ).toBe(id);
      const edit = {
        action: "edit",
        id,
        rev: 1,
        category: "Travel",
        key: randomUUID(),
      };
      expect((await send(edit)).statusCode).toBe(200);
      expect((await send({ ...edit, key: randomUUID() })).statusCode).toBe(409);
      expect((await send({ ...data, owner: "other" })).statusCode).toBe(422);
      expect(
        (await app.inject({ url, headers: { cookie: phone } })).json().rows[0],
      ).toMatchObject({
        category: "Travel",
        history: [{ action: "edit" }, { action: "add" }],
      });
      expect(
        (
          await send({
            action: "undo",
            id,
            rev: 2,
            operation: edit.key,
            key: randomUUID(),
            reason: "Restore",
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await app.inject({ url, headers: { cookie } })).json().rows[0]
          .category,
      ).toBe("Dining");
      const late = randomUUID();
      const resolve = (k: string) =>
        app.inject({
          url: "/api/v1/operations/" + k + "/resolve",
          method: "POST",
          headers: { origin, cookie },
        });
      expect((await resolve(key)).json().committed).toBe(true);
      expect((await resolve(late)).json().committed).toBe(false);
      expect((await send({ ...data, key: late })).statusCode).toBe(409);
      await app.close();
    }),
  30000,
);

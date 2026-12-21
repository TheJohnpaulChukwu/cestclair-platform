import { test, expect } from "vitest";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { createApp } from "../../src/app.js";
import { passwordHash } from "../../src/access/password.service.js";
test(
  "sessions are independent, scoped, expire and revoke",
  async () =>
    withIsolatedLedger(async (admin, connect) => {
      const origin = "https://localhost",
        password = "a made up synthetic phrase";
      const pool = connect();
      await admin.query("insert into ledger.login(owner,hash) values($1,$2)", [
        ownerId,
        await passwordHash(password),
      ]);
      let now = Date.now();
      const app = createApp({
        pool,
        owner: ownerId,
        origin,
        clock: () => now,
      });
      const path = "/api/v1/session";
      const send = (secret = password, source = origin) =>
        app.inject({
          method: "POST",
          url: path,
          headers: { origin: source },
          payload: { password: secret },
        });
      const get = (cookie = "") =>
        app.inject({ url: path, headers: { cookie } });
      expect((await get()).statusCode).toBe(401);
      expect((await send(password, "https://other.invalid")).statusCode).toBe(
        403,
      );
      expect((await send("invalid")).statusCode).toBe(401);
      const a = await send(),
        b = await send();
      expect(a.statusCode).toBe(200);
      expect(a.headers["set-cookie"]).toContain("HttpOnly");
      const cookie = "__Host-cc=" + a.cookies[0]!.value;
      const phone = "__Host-cc=" + b.cookies[0]!.value;
      expect(cookie).not.toBe(phone);
      expect((await get(cookie)).headers["cache-control"]).toBe("no-store");
      expect(
        (
          await app.inject({
            url: path,
            method: "DELETE",
            headers: { origin, cookie },
          })
        ).statusCode,
      ).toBe(204);
      expect((await get(cookie)).statusCode).toBe(401);
      expect((await get(phone)).statusCode).toBe(200);
      now += 3600_000;
      expect((await get(phone)).statusCode).toBe(401);
      const c = await send();
      now += 86400000 * 8;
      expect((await get("__Host-cc=" + c.cookies[0]!.value)).statusCode).toBe(
        401,
      );
      for (let i = 0; i < 5; i++) await send("wrong");
      expect((await send()).statusCode).toBe(429);
      await app.close();
    }),
  30000,
);

import { test, expect } from "vitest";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";
import { createApp } from "../../src/app.js";
import { passwordHash } from "../../src/access/password.service.js";
test(
  "status heartbeat never renews idle or revoked credentials",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const origin = "https://localhost",
        password = "Example synthetic passphrase",
        url = "/api/v1/session";
      let now = Date.now();
      await admin.query("insert into ledger.login values($1,$2)", [
        ownerId,
        await passwordHash(password),
      ]);
      const app = createApp({
        pool: connect(),
        owner: ownerId,
        origin,
        clock: () => now,
      });
      try {
        const response = await app.inject({
          url,
          method: "POST",
          headers: { origin },
          payload: { password },
        });
        const cookie = "__Host-cc=" + response.cookies[0]!.value;
        for (let minute = 1; minute <= 31; minute++) {
          now += 60000;
          expect(
            (await app.inject({ url, headers: { cookie } })).statusCode,
            "minute " + minute,
          ).toBe(minute < 30 ? 200 : 401);
        }
      } finally {
        await app.close();
      }
    }),
  30000,
);

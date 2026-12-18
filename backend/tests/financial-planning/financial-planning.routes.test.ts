import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { createApp } from "../../src/app.js";
import {
  withIsolatedLedger,
  ownerId,
} from "../support/ledger-test-environment.js";

test(
  "plan requests require a session and replay the saved revision without a second write",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      const origin = "https://localhost";
      const token = "c".repeat(64);
      await admin.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        ownerId,
        createHash("sha256").update(token).digest("hex"),
        Date.now(),
      ]);
      const app = createApp({ pool: connect(), owner: ownerId, origin });
      const url = "/api/v1/plans";
      const payload = {
        action: "save",
        key: randomUUID(),
        rev: 0,
        month: "2026-12",
        profile: {
          id: randomUUID(),
          name: "Everyday",
          kind: "budget",
          lines: [],
        },
      };
      const send = (month: string) =>
        app.inject({
          method: "POST",
          url,
          headers: { origin, cookie: "__Host-cc=" + token },
          payload: { ...payload, month },
        });
      try {
        expect(
          (
            await app.inject({
              method: "POST",
              url,
              headers: { origin },
              payload,
            })
          ).statusCode,
        ).toBe(401);
        expect((await send(payload.month)).json()).toEqual({ rev: 1 });
        expect((await send(payload.month)).json()).toEqual({ rev: 1 });
        expect((await send("2027-01")).statusCode).toBe(409);
        expect(
          (await admin.query("select rev from ledger.plans")).rows,
        ).toEqual([{ rev: "1" }]);
      } finally {
        await app.close();
      }
    }),
  15000,
);

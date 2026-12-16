import { test, expect } from "vitest";
import { randomUUID as id } from "node:crypto";
import { Ledger } from "../backend/src/ledger.js";
import { isolated, principal } from "./manual-fixture.js";
import { progress } from "../shared/contracts/goals.js";
test(
  "shared transfers cannot be assigned twice, shrink below assigned funds or predate a goal",
  () =>
    isolated(async (_, connect) => {
      const l = new Ledger(connect(), principal),
        month = "2026-12",
        g = {
          id: id(),
          name: "House",
          start: "2026-12-01",
          opening: 100,
          target: 10001,
          monthly: 500,
          deadline: "2027-01",
          priority: 1,
          archived: false,
        },
        h = { ...g, id: id(), name: "Trip" };
      const op = (rev: number, data: object) =>
        l.plan({ key: id(), month, rev, ...data });
      await op(0, { action: "goal", goal: g });
      await op(1, { action: "goal", goal: h });
      const transfer = (kind: string) =>
        l.write({
          key: id(),
          date: "2026-12-10",
          action: "add",
          kind,
          merchant: "Example",
          currency: "CAD",
          cents: 1000,
          category: "Savings",
        });
      const t = await transfer("contribution"),
        w = await transfer("withdrawal");
      const assign = (event: string, a: number, b: number) => ({
        action: "assign",
        basis: { l: 2, r: event === t.id ? 4 : 5 },
        event,
        parts: [
          { goal: g.id, cents: a },
          { goal: h.id, cents: b },
        ],
      });
      await expect(op(2, assign(t.id, 501, 500))).rejects.toThrow("invalid");
      await op(2, assign(t.id, 500, 500));
      await expect(
        l.write({
          action: "edit",
          key: id(),
          id: t.id,
          rev: 1,
          cents: 999,
          reason: "Test",
        }),
      ).rejects.toThrow("invalid");
      await op(3, assign(w.id, 100, 100));
      await expect(
        op(4, { action: "goal", goal: { ...g, start: "2026-12-12" } }),
      ).rejects.toThrow("invalid");
      const plans = (await l.read()).plans!;
      expect(progress(plans, g, month)).toMatchObject({
        balance: 500,
        remaining: 9501,
        required: 4751,
      });
      expect(progress(plans, g, "2027-02").late).toBe(true);
      expect(
        progress(plans, { ...g, deadline: undefined }, month).required,
      ).toBeNull();
    }, true),
  30000,
);

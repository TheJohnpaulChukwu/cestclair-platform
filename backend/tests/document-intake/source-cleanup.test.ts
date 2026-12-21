import Fastify from "fastify";
import { expect, test, vi } from "vitest";
import { registerSourceLifecycle } from "../../src/document-intake/source-lifecycle.routes.js";
import { appConfig } from "../../src/config/app.config.js";
import {
  withIsolatedLedger,
  ownerId,
  latch,
} from "../support/ledger-test-environment.js";

test("cleanup skips overlapping polls, retries failed storage and stops at shutdown", () =>
  withIsolatedLedger(async (_, connect) => {
    const app = Fastify();
    const release = latch(),
      entered = latch();
    const keys = vi.fn(async () => ["a".repeat(32)]);
    const remove = vi
      .fn(async () => {})
      .mockRejectedValueOnce(Error("private path"));
    const warn = vi.spyOn(app.log, "warn");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const tick = () =>
      vi.advanceTimersByTimeAsync(appConfig.upload.cleanupIntervalMs);
    try {
      await registerSourceLifecycle(
        app,
        { pool: connect(), owner: ownerId, origin: "https://localhost" },
        {
          keys,
          remove,
          completeKeys: async () => [],
          readVerified: async () => null,
          stage: async () => {
            throw Error("unexpected stage");
          },
        },
      );
      expect(warn).toHaveBeenCalledWith("source cleanup pending");
      keys.mockImplementationOnce(async () => {
        entered.resolve();
        await release.promise;
        throw Error("sensitive key");
      });
      await tick();
      await entered.promise;
      await tick();
      expect(keys).toHaveBeenCalledTimes(2);
      release.resolve();
      await vi.waitFor(() =>
        expect(warn).toHaveBeenCalledWith("source cleanup unavailable"),
      );
      await tick();
      await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(2));
      await app.close();
      await tick();
      expect(keys).toHaveBeenCalledTimes(3);
    } finally {
      release.resolve();
      vi.useRealTimers();
      warn.mockRestore();
      await app.close();
    }
  }));

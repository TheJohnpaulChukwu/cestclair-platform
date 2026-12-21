import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sessionDigest, type OwnerContext } from "../access/session.service.js";
import { appConfig } from "../config/app.config.js";
import type { IntakeStorage } from "./document-storage.port.js";
import {
  closeSourceReview,
  inspectOriginal,
  reconcileSources,
} from "./source-lifecycle.service.js";

const locator = z.strictObject({ id: z.uuid(), slot: z.uuid() });

/** Register owner-only source access inside the explicitly enabled intake scope. */
export async function registerSourceLifecycle(
  api: FastifyInstance,
  ctx: OwnerContext,
  storage: IntakeStorage,
) {
  const url = "/api/v1/imports/:id/documents/:slot/original";
  api.get(url, async (req, reply) => {
    const { id, slot } = locator.parse(req.params);
    const bytes = await inspectOriginal(
      ctx,
      storage,
      id,
      slot,
      sessionDigest(req.headers.cookie),
    );
    return reply
      .type("application/octet-stream")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Disposition", "attachment")
      .send(bytes);
  });
  api.delete(url, async (req, reply) => {
    const { id, slot } = locator.parse(req.params);
    const { pendingDeletes } = await closeSourceReview(
      ctx,
      storage,
      id,
      slot,
      sessionDigest(req.headers.cookie),
    );
    if (pendingDeletes)
      return reply.code(202).send({ code: "cleanup_pending" });
    return reply.code(204).send();
  });
  const sweep = async () => {
    const { pendingDeletes } = await reconcileSources(ctx, storage);
    if (pendingDeletes) api.log.warn("source cleanup pending");
  };
  await sweep();
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!running)
      running = sweep()
        .catch(() => api.log.warn("source cleanup unavailable"))
        .finally(() => {
          running = undefined;
        });
  }, appConfig.upload.cleanupIntervalMs);
  timer.unref();
  api.addHook("onClose", async () => {
    clearInterval(timer);
    await running;
  });
}

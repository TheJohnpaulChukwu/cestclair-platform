import { changeBatch } from "./batch-action.service.js";
import { registerSourceLifecycle } from "./source-lifecycle.routes.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sessionDigest, type OwnerContext } from "../access/session.service.js";
import { uploadManifestSchema, uploadSlotSchema } from "./batch.contract.js";
import type { IntakeStorage } from "./document-storage.port.js";
import { acceptDocumentUpload } from "./document.service.js";
import {
  getUploadBatch,
  listRecentUploadBatches,
  reserveUploadBatch,
} from "./batch.service.js";
import { parseAndStageUpload } from "./upload.parser.js";

/** Keep raw multipart handling confined to the document endpoint. */
export async function registerDocumentIntakeRoutes(
  api: FastifyInstance,
  ownerContext: OwnerContext,
  storage: IntakeStorage,
) {
  await registerSourceLifecycle(api, ownerContext, storage);
  const importsPath = "/api/v1/imports";
  api.get(importsPath, () => listRecentUploadBatches(ownerContext));
  api.get(importsPath + "/:id", (req) =>
    getUploadBatch(
      ownerContext,
      z.object({ id: z.uuid() }).parse(req.params).id,
    ),
  );
  api.post(importsPath, async (req, reply) => {
    const batch = await reserveUploadBatch(
      ownerContext,
      uploadManifestSchema.parse(req.body),
    );
    return reply.code(202).send(batch);
  });
  const action = z.strictObject({
    key: z.uuid(),
    revision: z.int().nonnegative(),
  });
  api.post(importsPath + "/:id/cancel", (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return changeBatch(
      ownerContext,
      id,
      { kind: "cancel", ...action.parse(req.body) },
      sessionDigest(req.headers.cookie),
    );
  });
  api.post(importsPath + "/:id/documents/:slot/retry", (req) => {
    const { id, slot } = z
      .object({ id: z.uuid(), slot: z.uuid() })
      .parse(req.params);
    const body = action
      .extend({ replacement: uploadSlotSchema })
      .parse(req.body);
    return changeBatch(
      ownerContext,
      id,
      { kind: "replace", slot, ...body },
      sessionDigest(req.headers.cookie),
    );
  });
  api.register(async (files) => {
    files.addHook("onRequest", async (req, reply) => {
      const type = req.headers["content-type"] ?? "";
      if (
        !/^multipart\/form-data;\s*boundary=(?:[a-z0-9'()+_,./:=?-]{1,70}|"[a-z0-9'()+_,./:=?-]{1,70}")$/i.test(
          type,
        )
      )
        return reply.code(422).send({ code: "invalid" });
    });
    files.addContentTypeParser("multipart/form-data", (_req, stream, done) =>
      done(null, stream),
    );
    files.post(importsPath + "/:id/documents/:slot", async (req, reply) => {
      const { id: batchId, slot: slotId } = z
        .object({ id: z.uuid(), slot: z.uuid().toLowerCase() })
        .parse(req.params);
      const result = await acceptDocumentUpload(
        ownerContext,
        storage,
        batchId,
        slotId,
        sessionDigest(req.headers.cookie),
        (item, storageKey) =>
          parseAndStageUpload(req, item, storage, storageKey),
      );
      return reply.code(202).send(result);
    });
  });
}

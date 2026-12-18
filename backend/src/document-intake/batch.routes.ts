import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sessionDigest, type Access } from "../access/session.service.js";
import { manifest } from "./batch.contract.js";
import type { IntakeStorage } from "./document-storage.port.js";
import { accept, recover } from "./document.service.js";
import { lookup, recent, reserve } from "./batch.service.js";
import { receive } from "./upload.parser.js";

/** Keep raw multipart handling confined to the document endpoint. */
export async function registerIntake(
  api: FastifyInstance,
  ctx: Access,
  storage: IntakeStorage,
) {
  await recover(ctx, storage);
  const path = "/api/v1/imports";
  api.get(path, () => recent(ctx));
  api.get(path + "/:id", (req) =>
    lookup(ctx, z.object({ id: z.uuid() }).parse(req.params).id),
  );
  api.post(path, async (req, reply) => {
    const batch = await reserve(ctx, manifest.parse(req.body));
    return reply.code(202).send(batch);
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
    files.post(path + "/:id/documents/:slot", async (req, reply) => {
      const { id, slot } = z
        .object({ id: z.uuid(), slot: z.uuid().toLowerCase() })
        .parse(req.params);
      const result = await accept(
        ctx,
        storage,
        id,
        slot,
        sessionDigest(req.headers.cookie),
        (item, key) => receive(req, item, storage, key),
      );
      return reply.code(202).send(result);
    });
  });
}

import { Ledger } from "./ledger.js";

import { access, type Access } from "./access.js";
import Fastify from "fastify";
import { healthResponse } from "../../shared/contracts/health.js";
export function createApp(ctx?: Access) {
  const app = Fastify({ logger: false, bodyLimit: 16384 });
  app.get("/api/v1/health", () => healthResponse.parse({ status: "ok" }));
  if (ctx)
    app.register(async (api) => {
      access(api, ctx);
      const ledger = new Ledger(ctx.pool, ctx.owner);
      api.post("/api/v1/plans", (req) => ledger.plan(req.body));
      api.get("/api/v1/transactions", () => ledger.read());
      api.post("/api/v1/transactions", (req) => ledger.write(req.body));
      api.post<{ Params: { key: string } }>(
        "/api/v1/operations/:key/resolve",
        (req) => ledger.resolve(req.params.key),
      );
      api.get<{ Params: { key: string } }>(
        "/api/v1/operations/:key",
        async (req, reply) =>
          (await ledger.receipt(req.params.key)) ??
          reply.code(404).send({ code: "missing" }),
      );
    });
  return app;
}

import type { FastifyInstance } from "fastify";
import type { Ledger } from "./ledger.service.js";

/** Bind manual entry, receipt lookup and lost-reply resolution under the session hooks. */
export function registerLedger(api: FastifyInstance, ledger: Ledger) {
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
}

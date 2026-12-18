import type { FastifyInstance } from "fastify";
import type { LedgerService } from "./ledger.service.js";

/** Bind manual entry, receipt lookup and lost-reply resolution under the session hooks. */
export function registerLedgerRoutes(
  api: FastifyInstance,
  ledger: LedgerService,
) {
  api.get("/api/v1/transactions", () => ledger.getLedgerSnapshot());
  api.post("/api/v1/transactions", (req) =>
    ledger.submitTransactionCommand(req.body),
  );
  api.post<{ Params: { key: string } }>(
    "/api/v1/operations/:key/resolve",
    (req) => ledger.confirmOrCancelOperation(req.params.key),
  );
  api.get<{ Params: { key: string } }>(
    "/api/v1/operations/:key",
    async (req, reply) =>
      (await ledger.getOperationReceipt(req.params.key)) ??
      reply.code(404).send({ code: "missing" }),
  );
}

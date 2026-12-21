import type { FastifyInstance } from "fastify";
import type { LedgerService } from "../ledger/ledger.service.js";

/** Submit plan commands through the same owner transaction boundary as posting. */
export function registerFinancialPlanningRoutes(
  api: FastifyInstance,
  ledger: Pick<LedgerService, "applyFinancialPlanChange">,
) {
  api.post("/api/v1/plans", (req) => ledger.applyFinancialPlanChange(req.body));
}

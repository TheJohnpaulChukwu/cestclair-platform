import type { FastifyInstance } from "fastify";
import type { Ledger } from "../ledger/ledger.service.js";

/** Submit plan commands through the same owner transaction boundary as posting. */
export function registerFinancialPlanningRoutes(
  api: FastifyInstance,
  ledger: Pick<Ledger, "plan">,
) {
  api.post("/api/v1/plans", (req) => ledger.plan(req.body));
}

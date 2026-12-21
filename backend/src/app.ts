import { appConfig } from "./config/app.config.js";
import { localStorage } from "./infrastructure/storage/local-storage.adapter.js";
import { registerDocumentIntakeRoutes } from "./document-intake/batch.routes.js";
import { LedgerService } from "./ledger/ledger.service.js";
import { registerLedgerRoutes } from "./ledger/ledger.routes.js";
import { registerFinancialPlanningRoutes } from "./financial-planning/financial-planning.routes.js";
import { registerSessionRoutes } from "./access/session.routes.js";
import type { OwnerContext } from "./access/session.service.js";
import Fastify from "fastify";
import { healthResponse } from "../../shared/contracts/health.js";

/** Only an explicit private root enables synthetic intake. */
export function createApp(ownerContext?: OwnerContext, intakeRoot?: string) {
  const app = Fastify({ logger: false, bodyLimit: appConfig.requestBodyBytes });
  app.get("/api/v1/health", () => healthResponse.parse({ status: "ok" }));
  if (ownerContext)
    app.register(async (api) => {
      registerSessionRoutes(api, ownerContext);
      if (intakeRoot) {
        api.addHook("onRequest", async (req, reply) => {
          if (req.routeOptions.url === "/api/v1/transactions")
            reply.header("X-Document-Intake", "enabled");
        });
        api.register(async (scope) =>
          registerDocumentIntakeRoutes(
            scope,
            ownerContext,
            await localStorage(intakeRoot, ownerContext.owner),
          ),
        );
      }
      const ledger = new LedgerService(ownerContext.pool, ownerContext.owner);
      registerFinancialPlanningRoutes(api, ledger);
      registerLedgerRoutes(api, ledger);
    });
  return app;
}

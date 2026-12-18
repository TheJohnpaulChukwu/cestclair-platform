import { appConfig } from "./config/app.config.js";
import { localStorage } from "./infrastructure/storage/local-storage.adapter.js";
import { registerIntake } from "./document-intake/batch.routes.js";
import { Ledger } from "./ledger/ledger.service.js";
import { registerLedger } from "./ledger/ledger.routes.js";
import { registerFinancialPlanningRoutes } from "./financial-planning/financial-planning.routes.js";
import { access } from "./access/session.routes.js";
import type { Access } from "./access/session.service.js";
import Fastify from "fastify";
import { healthResponse } from "../../shared/contracts/health.js";

/** Only an explicit private root enables synthetic intake. */
export function createApp(ctx?: Access, intakeRoot?: string) {
  const app = Fastify({ logger: false, bodyLimit: appConfig.requestBodyBytes });
  app.get("/api/v1/health", () => healthResponse.parse({ status: "ok" }));
  if (ctx)
    app.register(async (api) => {
      access(api, ctx);
      if (intakeRoot)
        api.register(async (scope) =>
          registerIntake(scope, ctx, await localStorage(intakeRoot, ctx.owner)),
        );
      const ledger = new Ledger(ctx.pool, ctx.owner);
      registerFinancialPlanningRoutes(api, ledger);
      registerLedger(api, ledger);
    });
  return app;
}

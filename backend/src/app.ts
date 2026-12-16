import { access, type Access } from "./access.js";
import Fastify from "fastify";
import { healthResponse } from "../../shared/contracts/health.js";
export function createApp(ctx?: Access) {
  const app = Fastify({ logger: false, bodyLimit: 16384 });
  app.get("/api/v1/health", () => healthResponse.parse({ status: "ok" }));
  if (ctx)
    app.register(async (api) => {
      access(api, ctx);
    });
  return app;
}

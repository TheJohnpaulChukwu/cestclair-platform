import Fastify from "fastify";
import { healthResponse } from "../../shared/contracts/health.js";
export function createApp() {
  const app = Fastify({ logger: false });
  app.get("/api/v1/health", () => healthResponse.parse({ status: "ok" }));
  return app;
}

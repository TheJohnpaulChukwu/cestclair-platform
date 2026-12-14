import { expect, test } from "vitest";
import { createApp } from "../backend/src/app.js";
test("health returns only a service status without a database connection", async () => {
  const app = createApp();
  try {
    const result = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ status: "ok" });
  } finally {
    await app.close();
  }
});

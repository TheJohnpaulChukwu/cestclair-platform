import { test, expect } from "vitest";
import { appConfig } from "../../src/config/app.config.js";
test("browser settings expose only same-origin routing and browser timing", () => {
  expect(appConfig).toEqual({
    apiBasePath: "/api/v1/",
    sessionPollMs: 60000,
    requestTimeoutMs: 9000,
  });
});

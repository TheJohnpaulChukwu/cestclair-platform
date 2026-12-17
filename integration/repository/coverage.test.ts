import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolveConfig } from "vite";
test("integrated verification requires per-file coverage for the backend and contracts", async () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  expect(pkg.scripts.verify).toContain("npm run test:coverage");
  expect(pkg.scripts["test:coverage"]).toContain("--coverage");
  const config = await resolveConfig(
    { configFile: "vitest.config.ts" },
    "serve",
  );
  const coverage = config.test?.coverage;
  expect(coverage?.include).toEqual([
    "backend/src/**/*.ts",
    "shared/contracts/**/*.ts",
  ]);
  expect(coverage?.thresholds).toMatchObject({
    perFile: true,
    lines: 80,
    functions: 80,
    statements: 80,
    branches: 60,
  });
});

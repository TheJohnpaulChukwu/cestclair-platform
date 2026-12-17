import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      thresholds: {
        perFile: true,
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 60,
      },
      include: ["backend/src/**/*.{ts,tsx}", "shared/contracts/**/*.ts"],
      reportsDirectory: "backend/coverage",
      reporter: ["text", "json-summary"],
    },
  },
});

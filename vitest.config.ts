import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["backend/src/**/*.ts", "shared/contracts/**/*.ts"],
      reporter: ["text", "json-summary"],
      thresholds: {
        perFile: true,
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 60,
      },
    },
  },
});

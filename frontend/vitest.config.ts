import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      thresholds: {
        lines: 17.59,
        statements: 18.55,
        functions: 19.76,
        branches: 16.78,
      },
      include: ["frontend/src/**/*.{ts,tsx}"],
      reportsDirectory: "frontend/coverage",
      reporter: ["text", "json-summary"],
    },
  },
});

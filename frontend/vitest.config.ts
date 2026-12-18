import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      thresholds: {
        lines: 81,
        statements: 80,
        functions: 72,
        branches: 70,
        "frontend/src/{*,!(ui-prototypes)/**/*}.{ts,tsx}": {
          lines: 90,
          statements: 88,
          functions: 83,
          branches: 77,
        },
      },
      include: ["frontend/src/**/*.{ts,tsx}"],
      reportsDirectory: "frontend/coverage",
      reporter: ["text", "json-summary"],
    },
  },
});

import { ESLint } from "eslint";
import { expect, test } from "vitest";
import { resolveConfig } from "vite";
import ts from "typescript";

test.each(["frontend/src/example.ts", "shared/contracts/example.ts"])(
  "blocks server imports from %s",
  async (filePath) => {
    const lint = new ESLint();
    for (const source of [
      "node:fs",
      "fs",
      "pg",
      "../../backend/src/app.js",
      "../../database/config.js",
    ]) {
      const [result] = await lint.lintText('import "' + source + '";', {
        filePath,
      });
      expect(
        result?.messages.some(
          (message) => message.ruleId === "no-restricted-imports",
        ),
        source,
      ).toBe(true);
    }
  },
);
test("browser has no Node ambient types", () => {
  const raw = ts.readConfigFile("frontend/tsconfig.json", ts.sys.readFile);
  expect(raw.error).toBeUndefined();
  const options = ts.parseJsonConfigFileContent(
    raw.config,
    ts.sys,
    "frontend",
  ).options;
  expect(options.types).toEqual(["vite/client"]);
});
test("Vite does not expose generic environment or public files", async () => {
  const config = await resolveConfig({ root: "frontend" }, "build");
  expect(config.envPrefix).toBe("VITE_PUBLIC_");
  expect(config.publicDir).toBeFalsy();
});

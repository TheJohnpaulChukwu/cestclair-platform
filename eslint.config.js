import { builtinModules } from "node:module";
import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", "coverage/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["frontend/src/**/*.{ts,tsx}", "shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [...builtinModules, "pg"],
          patterns: ["**/backend/**", "**/database/**", "node:*", "pg/*"],
        },
      ],
    },
  },
];

import { builtinModules } from "node:module";
import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/.venv/**",
      "**/.mypy_cache/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["backend/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["**/frontend/**", "**/intelligence/**"] },
      ],
    },
  },
  ...ts.configs.recommended,
  {
    files: ["frontend/src/**/*.{ts,tsx}", "shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [...builtinModules, "pg"],
          patterns: [
            "**/backend/**",
            "**/intelligence/**",
            "**/database/**",
            "node:*",
            "pg/*",
          ],
        },
      ],
    },
  },
];

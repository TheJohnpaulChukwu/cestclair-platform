import { builtinModules } from "node:module";
import base from "../eslint.config.js";
export default [
  ...base,
  {
    files: ["src/**/*.{ts,tsx}"],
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

import base from "../eslint.config.js";
export default [
  ...base,
  {
    files: ["**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: ["**/frontend/**", "**/intelligence/**"] },
      ],
    },
  },
];

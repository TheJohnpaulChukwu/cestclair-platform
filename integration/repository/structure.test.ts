import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { test, expect } from "vitest";

const root = "backend/src";
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
  (name) => name.endsWith(".ts"),
);
test("backend paths identify a domain, subject and role outside the entry point", () => {
  expect(
    files.filter(
      (name) =>
        name !== "app.ts" &&
        !/^.+\/[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\.ts$/.test(
          name.replaceAll("\\", "/"),
        ),
    ),
  ).toEqual([]);
});
test("backend routes contain no database calls", () => {
  for (const file of files.filter((name) => name.endsWith(".routes.ts"))) {
    expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(
      /\.query\s*\(|from "pg"/,
    );
  }
});
test("local backend module dependencies stay acyclic", () => {
  const modules = new Set(files);
  const checked = new Set<string>();
  function visit(file: string, path: string[]) {
    if (checked.has(file)) return;
    if (path.includes(file)) throw Error([...path, file].join(" -> "));
    const source = readFileSync(join(root, file), "utf8");
    for (const { fileName } of ts.preProcessFile(source).importedFiles) {
      if (!fileName.startsWith(".")) continue;
      const target = join(dirname(file), fileName.replace(/\.js$/, ".ts"));
      if (modules.has(target)) visit(target, [...path, file]);
    }
    checked.add(file);
  }
  for (const file of files) visit(file, []);
});

test("backend connection lifecycle stays in database infrastructure", () => {
  const violations = files.filter(
    (file) =>
      !file.replaceAll("\\", "/").startsWith("infrastructure/database/") &&
      /\.(connect|release|end)\(|new pg\.Pool\(/.test(
        readFileSync(join(root, file), "utf8"),
      ),
  );
  expect(violations).toEqual([]);
});

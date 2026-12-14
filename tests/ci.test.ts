import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
const workflow = readFileSync(".github/workflows/verify.yml", "utf8");
test("workflow uses immutable action revisions and read-only checkout", () => {
  const revisions = Array.from(
    workflow.matchAll(/uses:\s+(\S+)/g),
    (match) => match[1],
  );
  expect(revisions).toHaveLength(2);
  for (const ref of revisions)
    expect(ref).toMatch(/^actions\/(checkout|setup-node)@[0-9a-f]{40}$/);
  expect(workflow).toContain("contents: read");
  expect(workflow).toContain("persist-credentials: false");
});
test("CI uses the pinned npm release and skips dependency lifecycle scripts", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  expect(workflow).toContain(pkg.packageManager);
  expect(workflow).toContain("npm ci --ignore-scripts");
  expect(workflow).toContain("npm run verify");
});

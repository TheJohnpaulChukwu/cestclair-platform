import { expect, test } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

test.each([
  ["damaged format", "PNG and JXEG first.", true, "Image formats"],
  ["private path", "/Users/example/ledger", true, "Private reference"],
  ["snapshot", "const snapshot={rev:0,data:{}}", true, "Private reference"],
  ["broken link", "[missing](unknown.md)", true, "Broken link"],
  ["altered contents", "Change", false, "integrity"],
] as const)("rejects %s", (kind, change, refresh, reason) => {
  const root = mkdtempSync(join(tmpdir(), "spec-case-"));
  try {
    cpSync("docs", join(root, "docs"), { recursive: true });
    const name = "docs/baseline/planning/product/05-imports.md";
    const file = join(root, name);
    const original = readFileSync(file, "utf8");
    const changed =
      kind === "damaged format"
        ? original.replace(/PNG and .*? first\./, change)
        : original + "\n" + change;
    writeFileSync(file, changed);
    if (refresh) {
      const manifest = join(root, "docs/baseline.sha256");
      const hash = (text: string) =>
        createHash("sha256").update(text).digest("hex");
      writeFileSync(
        manifest,
        readFileSync(manifest, "utf8").replace(hash(original), hash(changed)),
      );
    }
    const result = spawnSync(
      process.execPath,
      [resolve("scripts/verify-documentation.mjs")],
      {
        cwd: root,
        encoding: "utf8",
      },
    );
    expect(result.stderr).toContain(reason);
    expect(result.status).toBe(1);
  } finally {
    rmSync(root, { recursive: true });
  }
});
test("checks links in amendments outside the frozen baseline", () => {
  const root = mkdtempSync(join(tmpdir(), "spec-links-"));
  try {
    cpSync("docs", join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "docs/erratum.md"), "[missing](absent.md)");
    const result = spawnSync(
      process.execPath,
      [resolve("scripts/verify-documentation.mjs")],
      {
        cwd: root,
        encoding: "utf8",
      },
    );
    expect(result.stderr).toContain("Broken link");
  } finally {
    rmSync(root, { recursive: true });
  }
});

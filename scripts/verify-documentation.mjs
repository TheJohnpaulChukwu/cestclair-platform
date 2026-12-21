import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
const readUtf8 = (path) => readFileSync(path, "utf8");
const baselineFiles = readdirSync("docs/baseline", { recursive: true })
  .filter((file) => file.endsWith(".md"))
  .map((file) => "docs/baseline/" + file)
  .sort();
const baselineManifest =
  baselineFiles
    .map(
      (file) =>
        createHash("sha256").update(readUtf8(file)).digest("hex") + "  " + file,
    )
    .join("\n") + "\n";
if (
  !baselineFiles.length ||
  baselineManifest !== readUtf8("docs/baseline.sha256")
)
  throw Error("Baseline integrity check failed");
for (const file of baselineFiles) {
  const body = readUtf8(file);
  if (
    /\/Users\/|\/home\/|context\/private\/|libfile_|const\s+snapshot\s*=/i.test(
      body,
    )
  )
    throw Error("Private reference in " + file);
  if (
    file.endsWith("/05-imports.md") &&
    (!body.includes("PNG and JPEG first.") || !body.includes("PNG/JPEG"))
  )
    throw Error("Image formats changed in " + file);
}
for (const file of [
  ...readdirSync("docs", { recursive: true })
    .filter((name) => name.endsWith(".md"))
    .map((name) => "docs/" + name),
  ...readdirSync(".").filter((name) => name.endsWith(".md")),
]) {
  for (const [, target] of readUtf8(file).matchAll(/\]\(([^)]+)\)/g)) {
    if (
      !/^https?:/.test(target) &&
      !existsSync(resolve(dirname(file), target.split("#")[0]))
    )
      throw Error("Broken link in " + file + " to " + target);
  }
}

import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
const workflow = readFileSync(".github/workflows/verify.yml", "utf8");
test("workflow uses immutable action revisions and read-only checkout", () => {
  const revisions = Array.from(
    workflow.matchAll(/uses:\s+(\S+)/g),
    (match) => match[1] ?? "",
  );
  expect(revisions).toHaveLength(7);
  for (const app of ["frontend", "backend", "intelligence"]) {
    const path = ".github/workflows/" + app + ".yml";
    expect(revisions).toContain("./" + path);
    const job = readFileSync(path, "utf8");
    expect(job).toContain("contents: read");
    expect(job).toContain("persist-credentials: false");
    if (app === "backend") {
      expect(job).toContain("npm run verify:static --workspace backend");
      expect(job).toContain("npm run test:coverage --workspace backend");
    } else {
      expect(job).toContain(
        app === "intelligence"
          ? "sh intelligence/verify.sh"
          : "npm run verify --workspace frontend",
      );
    }
    for (const [, ref] of job.matchAll(/uses:\s+(\S+)/g))
      expect(ref).toMatch(/^actions\/(checkout|setup-node)@[0-9a-f]{40}$/);
  }
  for (const ref of revisions.filter((ref) => !ref.startsWith("./")))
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

test("local and hosted verification require the locked Python gate", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
  expect(scripts.verify.split(" && ")).toContain("npm run verify:python");
  for (const check of [
    "ruff format --check",
    "ruff check",
    "mypy",
    "coverage run",
    "coverage report",
  ]) {
    expect(scripts["verify:python"]).toContain("sh verify.sh");
    expect(readFileSync("intelligence/verify.sh", "utf8")).toContain(check);
  }
  expect(workflow).toContain("uv sync --locked");
  expect(workflow.indexOf("uv sync --locked")).toBeLessThan(
    workflow.indexOf("npm run verify"),
  );
});
test("each application owns a test suite and can run its checks separately", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  expect(pkg.workspaces).toEqual(["frontend", "backend"]);
  for (const app of pkg.workspaces) {
    const manifest = JSON.parse(readFileSync(app + "/package.json", "utf8"));
    expect(manifest.scripts.test).toContain(app + "/tests");
    if (app === "backend") {
      expect(manifest.scripts.verify).toBe(
        "npm run verify:static && npm run test:coverage",
      );
      expect(manifest.scripts["verify:static"]).toBe(
        "prettier --check src tests && npm run lint && npm run types && npm run build",
      );
    } else expect(manifest.scripts.verify).toContain("npm run lint");
    expect(manifest.scripts.verify).not.toContain("uv ");
  }
  expect(readFileSync("intelligence/pyproject.toml", "utf8")).toContain(
    "pytest",
  );
});

test("CI partitions browser work and retains integration and shared coverage", async () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  expect(workflow).toContain("shard: [1, 2, 3, 4]");
  expect(workflow).toContain("fail-fast: false");
  expect(workflow).toContain(
    "JOURNEY_SHARD: ${{ matrix.shard }}/${{ strategy.job-total }}",
  );
  expect(workflow).toContain("npm run verify:integration");
  expect(workflow.split("  browser:")[0]).toContain(
    "bash scripts/ci-postgres.sh",
  );
  expect(workflow).toContain("npm run test:browser");
  expect(workflow).not.toMatch(/run: npm run verify$/m);
  for (const step of [
    "format:check",
    "lint",
    "types",
    "docs",
    "test:integration",
  ])
    expect(pkg.scripts["verify:integration"].split(" && ")).toContain(
      "npm run " + step,
    );
  const backend = (await import("../../backend/vitest.config.js")).default.test
    ?.coverage;
  const root = (await import("../../vitest.config.js")).default.test?.coverage;
  expect(backend?.include).toContain("shared/contracts/**/*.ts");
  expect(backend?.thresholds).toEqual(root?.thresholds);
});

test("CI caches npm downloads and retains clean, locked installs", () => {
  for (const name of ["backend", "frontend", "verify"]) {
    const yaml = readFileSync(".github/workflows/" + name + ".yml", "utf8");
    for (const job of yaml.split("actions/setup-node@").slice(1)) {
      expect(job).toContain("cache: npm");
      expect(job).toContain("cache-dependency-path: package-lock.json");
      expect(job).toContain("npm ci --ignore-scripts");
    }
  }
});

test("CI prepares native PostgreSQL privately and bounds browser concurrency", () => {
  const installer = readFileSync("scripts/ci-postgres.sh", "utf8");
  expect(installer).toContain("signed-by=");
  expect(installer).toContain("Dir::Etc::sourceparts=-");
  expect(installer).toContain("dpkg-deb --extract");
  expect(installer).not.toContain("sudo");
  expect(workflow).toContain('JOURNEY_CONCURRENCY: "2"');
});

test("backend coverage runs independently of static checks", () => {
  const job = readFileSync(".github/workflows/backend.yml", "utf8");
  expect(job).toContain("check: [static, coverage]");
  expect(job).toContain("fail-fast: false");
  expect(job).toContain("if: matrix.check == 'static'");
  expect(job).toContain("if: matrix.check == 'coverage'");
});

test("Python lint and formatting discover ignored checkouts and reject empty roots", () => {
  const gate = readFileSync("intelligence/verify.sh", "utf8");
  expect(gate).toContain("for root in src tests");
  expect(gate).toContain(
    'ruff check --show-files --no-respect-gitignore "$root"',
  );
  expect(gate).toContain('test -n "$files"');
  expect(gate).toContain(
    "ruff format --check --no-respect-gitignore src tests",
  );
  expect(gate).toContain("ruff check --no-respect-gitignore src tests");
});

test("the integration job prepares locked PDF dependencies before starting parallel contract peers", () => {
  expect(workflow).toContain("uv sync --locked --group pdf --no-build");
});

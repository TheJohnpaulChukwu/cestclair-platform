import { test, expect, vi } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import {
  assertFreshTarget,
  assertNoOverrides,
  withCluster,
} from "./cluster.js";
test.each([
  "PGHOST",
  "PGPORT",
  "PGDATA",
  "DATABASE_URL",
  "PGSERVICE",
  "PGDATABASE",
])("rejects %s before spawning", (key) => {
  expect(() => assertNoOverrides({ [key]: "untrusted" })).toThrow(/override/);
});
test("the real runner refuses a configured database URL before connecting", async () => {
  const callback = vi.fn();
  vi.stubEnv("DATABASE_URL", "postgresql://invalid.invalid/example");
  try {
    await expect(withCluster(callback)).rejects.toThrow(/override/);
    expect(callback).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
test("refuses paths outside the sandbox, existing data and symlinks", () => {
  const root = mkdtempSync(realpathSync("/tmp") + "/cc-check-");
  try {
    const target = join(root, "data");
    expect(() => assertFreshTarget(root, target)).not.toThrow();
    expect(() => assertFreshTarget(root, root + "-other/data")).toThrow();
    mkdirSync(target);
    expect(() => assertFreshTarget(root, target)).toThrow();
    rmSync(target, { recursive: true });
    symlinkSync("/tmp", target);
    expect(() => assertFreshTarget(root, target)).toThrow();
    expect(() => assertFreshTarget(root, join(target, "child"))).toThrow();
  } finally {
    rmSync(root, { recursive: true });
  }
});
test("real isolated PostgreSQL rolls back and cleans up even after a failed test", async () => {
  let directory = "";
  await expect(
    withCluster(async (client) => {
      const result = await client.query(
        "SELECT current_setting('data_directory') AS dir, current_setting('listen_addresses') AS addresses, inet_server_addr() AS ip, current_database() AS db",
      );
      expect(result.rows[0]).toMatchObject({
        addresses: "",
        ip: null,
        db: "cestclair_test",
      });
      directory = result.rows[0].dir;
      expect(existsSync(directory)).toBe(true);
      await client.query("CREATE TEMP TABLE probe (amount integer)");
      await client.query("BEGIN");
      await client.query("INSERT INTO probe VALUES (2000)");
      await client.query("ROLLBACK");
      expect((await client.query("SELECT * FROM probe")).rowCount).toBe(0);
      throw new Error("deliberate test failure");
    }),
  ).rejects.toThrow("deliberate test failure");
  expect(directory).toBeTruthy();
  expect(existsSync(directory)).toBe(false);
}, 30000);

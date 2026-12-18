import { test, expect } from "vitest";
import {
  mkdtemp,
  stat,
  rm,
  symlink,
  chmod,
  writeFile,
  readFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localStorage } from "../../../src/infrastructure/storage/local-storage.adapter.js";
import { principal } from "../../support/manual-fixture.js";
import { createHash } from "node:crypto";
test("private writes are exclusive, bounded and removable even after interruption", async () => {
  const root = await mkdtemp(join(tmpdir(), "cc-private-"));
  try {
    const dir = join(
      root,
      createHash("sha256").update(principal).digest("hex"),
    );
    const key = "a".repeat(32);
    const store = await localStorage(root, principal);
    async function* parts() {
      yield Buffer.from("abc");
      yield Buffer.from("def");
    }
    await expect(store.stage(key, parts(), 5)).rejects.toThrow("size");
    await expect(store.stage(key, parts(), 7)).rejects.toThrow("invalid");
    expect(await store.keys()).toEqual([]);
    await store.stage(key, parts(), 6);
    expect((await stat(join(dir, key))).mode & 0o777).toBe(0o600);
    await expect(store.stage(key, parts(), 6)).rejects.toThrow();
    expect(await readFile(join(dir, key), "utf8")).toBe("abcdef");
    await store.remove(key);
    await store.remove(key);
    await writeFile(join(dir, key + ".part"), "interrupted");
    expect(await store.keys()).toEqual([key]);
    await store.remove(key);
    await expect(store.remove("../escape")).rejects.toThrow("invalid");
    await expect(localStorage("relative", principal)).rejects.toThrow();
    const alias = join(root, "alias");
    await symlink(dir, alias);
    await expect(localStorage(alias, principal)).rejects.toThrow();
    await chmod(dir, 0o755);
    await expect(localStorage(root, principal)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

import { constants } from "node:fs";
import { createHash } from "node:crypto";
import {
  mkdir,
  open,
  realpath,
  stat,
  link,
  unlink,
  readdir,
} from "node:fs/promises";
import { isAbsolute, join, resolve, dirname, basename } from "node:path";
import { OperationRejectedError } from "../../common/operation-rejected.error.js";
import type { IntakeStorage } from "../../document-intake/document-storage.port.js";

/** Reject symlinks and shared directories before touching staged bytes. */
async function privateDirectory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await stat(path);
  if (
    (await realpath(path)) !== resolve(path) ||
    (info.mode & 0o077) !== 0 ||
    info.uid !== process.getuid?.()
  )
    throw Error("Unsafe storage root");
}

/** Create a private directory per owner. Never accept paths from upload metadata. */
export async function localStorage(
  root: string,
  owner: string,
): Promise<IntakeStorage> {
  if (!isAbsolute(root)) throw Error("Absolute storage root required");
  const base = join(await realpath(dirname(root)), basename(root));
  await privateDirectory(base);
  const dir = join(base, createHash("sha256").update(owner).digest("hex"));
  await privateDirectory(dir);

  /** Keep path construction inside the adapter, including during recovery. */
  function path(key: string) {
    if (!/^[0-9a-f]{32}$/.test(key))
      throw new OperationRejectedError("invalid");
    return join(dir, key);
  }

  /** Only a missing path counts as an already completed deletion. */
  async function discard(file: string) {
    try {
      await unlink(file);
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ))
        throw error;
    }
  }
  return {
    async completeKeys() {
      return (await readdir(dir, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && /^[a-f0-9]{32}$/.test(entry.name))
        .map((entry) => entry.name);
    },
    async readVerified(key, size, digest) {
      const fd = await open(
        path(key),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const info = await fd.stat();
        if (!info.isFile() || info.size !== size) return null;
        const bytes = Buffer.alloc(size + 1);
        let count = 0;
        while (count < bytes.length) {
          const { bytesRead } = await fd.read(
            bytes,
            count,
            bytes.length - count,
            null,
          );
          if (!bytesRead) break;
          count += bytesRead;
        }
        if (count !== size) return null;
        const snapshot = bytes.subarray(0, size);
        const actual = createHash("sha256")
          .update(owner)
          .update("\0")
          .update(snapshot)
          .digest("hex");
        return actual === digest ? snapshot : null;
      } finally {
        await fd.close();
      }
    },
    /** Collapse a partial hard-link publication into one cleanup key. */
    async keys() {
      return [
        ...new Set(
          (await readdir(dir))
            .filter((n) => /^[a-f0-9]{32}(\.part)?$/.test(n))
            .map((n) => n.slice(0, 32)),
        ),
      ];
    },
    /** Remove both names left by an interrupted publication. */
    async remove(key) {
      await discard(path(key) + ".part");
      await discard(path(key));
    },
    /** Enforce the exact reservation, then sync file and directory before receipt. */
    async stage(key, bytes, maxBytes) {
      const final = path(key),
        temp = final + ".part";
      const hash = createHash("sha256").update(owner).update("\0");
      let size = 0;
      const fd = await open(temp, "wx", 0o600);
      try {
        try {
          for await (const chunk of bytes) {
            size += chunk.byteLength;
            if (size > maxBytes) throw new OperationRejectedError("size");
            hash.update(chunk);
            await fd.writeFile(chunk);
          }
          if (size !== maxBytes) throw new OperationRejectedError("invalid");
          await fd.sync();
        } finally {
          await fd.close();
        }
        // Atomic create without replacing an existing source.
        await link(temp, final);
      } finally {
        await discard(temp);
      }
      const folder = await open(dir, "r");
      try {
        await folder.sync();
      } finally {
        await folder.close();
      }
      return { size, digest: hash.digest("hex") };
    },
  };
}

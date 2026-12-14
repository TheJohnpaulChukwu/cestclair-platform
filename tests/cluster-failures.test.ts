import { test, expect, vi } from "vitest";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  existsSync,
  realpathSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { withCluster } from "./cluster.js";

// Command-level fault injection only. No real server can start in this fake PATH.
test.each(["version", "start", "stop", "both"])(
  "handles %s failure without hiding a cluster error",
  async (mode) => {
    const bin = mkdtempSync(join(realpathSync("/tmp"), "cc-tools-"));
    const marker = join(bin, "calls");
    let retained = "";
    try {
      for (const tool of ["postgres", "pg_ctl", "createdb", "initdb"]) {
        const version =
          mode === "version" && tool === "createdb" ? "16.9" : "17.12";
        const body = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "${tool} (PostgreSQL) ${version}"; exit 0; fi
echo "${tool} $*" >> "${marker}"
case "${tool} $*" in
 "initdb "*) /bin/mkdir "$2" ;;
 "pg_ctl "*start) echo startup-marker >&2; exit 1 ;;
 "pg_ctl "*stop) ${mode === "both" || mode === "stop" ? "echo shutdown-marker >&2; exit 1" : "exit 0"} ;;
 *) exit 2 ;;
esac
`;
        writeFileSync(
          join(bin, tool),
          mode === "stop"
            ? body.replace("echo startup-marker >&2; exit 1", "exit 0")
            : body,
          { mode: 0o700 },
        );
      }
      vi.stubEnv("PATH", bin);
      const failure = await withCluster(async () => {}).catch(
        (e: unknown) => e,
      );
      const calls = existsSync(marker) ? readFileSync(marker, "utf8") : "";
      const root = calls.match(/initdb -D (\/[^ ]+?)\/data /)?.[1];
      if (root && existsSync(root)) retained = root;
      if (mode === "version") {
        expect(calls).toBe("");
        expect(String(failure)).toContain("PostgreSQL 17");
        return;
      }
      expect(root).toBeTruthy();
      expect(calls).toContain("stop");
      if (mode === "start") {
        expect(String(failure)).toContain("startup-marker");
        expect(retained).toBe("");
      } else {
        expect(retained).toBe(root);
        expect(failure).toBeInstanceOf(AggregateError);
        const details = (failure as AggregateError).errors
          .map(String)
          .join(" ");
        expect(details).toContain(
          mode === "both" ? "startup-marker" : "createdb",
        );
        expect(details).toContain("shutdown-marker");
        expect(String(failure)).toContain(retained);
      }
    } finally {
      vi.unstubAllEnvs();
      if (
        dirname(retained) === realpathSync("/tmp") &&
        /^cc-pg-[a-zA-Z0-9]{6}$/.test(retained.split("/").at(-1) ?? "")
      ) {
        unlinkSync(join(retained, "data/postgresql.conf"));
        rmdirSync(join(retained, "data"));
        rmdirSync(retained);
      }
      rmSync(bin, { recursive: true });
    }
  },
);

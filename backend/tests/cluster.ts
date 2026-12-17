import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  lstatSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import pg from "pg";

export function assertNoOverrides(env: NodeJS.ProcessEnv) {
  if (
    Object.keys(env).some((key) =>
      /^(PG[A-Z_]+|DATABASE_URL|TEST_DATABASE_URL)$/.test(key),
    )
  )
    throw new Error("Database override refused");
}

export function assertFreshTarget(root: string, target: string) {
  if (
    realpathSync(root) !== root ||
    target !== join(root, "data") ||
    lstatSync(target, { throwIfNoEntry: false })
  )
    throw new Error("Unsafe test path");
}

// Resolve once so a second installation cannot supply pg_ctl or createdb.
function postgresBin() {
  for (const entry of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(entry)) continue;
    const init = join(entry, "initdb");
    if (lstatSync(init, { throwIfNoEntry: false }))
      return dirname(realpathSync(init));
  }
  throw new Error("PostgreSQL 17 tools missing from PATH");
}

// No caller-supplied cluster, connection URL or cleanup target.
export async function withCluster(run: (client: pg.Client) => Promise<void>) {
  assertNoOverrides(process.env);
  const bin = postgresBin();
  const root = mkdtempSync(join(realpathSync("/tmp"), "cc-pg-"));
  const data = join(root, "data");
  const execute = (program: string, args: string[]) =>
    execFileSync(join(bin, program), args, {
      env: { PATH: process.env.PATH, LC_ALL: "C", HOME: root },
      encoding: "utf8",
      stdio: "pipe",
      timeout: 30000,
    });
  let attempted = false;
  const failures: unknown[] = [];
  try {
    assertFreshTarget(root, data);
    let expected: string | undefined;
    for (const tool of ["initdb", "postgres", "pg_ctl", "createdb"]) {
      if (dirname(realpathSync(join(bin, tool))) !== bin)
        throw Error("Mixed PostgreSQL 17 tool paths");
      const version = execute(tool, ["--version"]).match(
        /PostgreSQL\) (17\.\d+)\b/,
      )?.[1];
      if (!version || (expected && expected !== version))
        throw Error("Matching PostgreSQL 17 tools required");
      expected = version;
    }
    execute("initdb", [
      "-D",
      data,
      "-U",
      "cc_test",
      "--encoding=UTF8",
      "--locale=C",
      "--auth-local=trust",
      "--auth-host=reject",
      "--no-sync",
    ]);
    appendFileSync(
      join(data, "postgresql.conf"),
      "\nlisten_addresses = ''\nunix_socket_directories = '" +
        root +
        "'\nunix_socket_permissions = 0700\n",
    );
    attempted = true;
    execute("pg_ctl", [
      "-D",
      data,
      "-l",
      join(root, "server.log"),
      "-w",
      "-t",
      "15",
      "start",
    ]);
    execute("createdb", [
      "-h",
      root,
      "-U",
      "cc_test",
      "-p",
      "5432",
      "cestclair_test",
    ]);
    const client = new pg.Client({
      host: root,
      port: 5432,
      user: "cc_test",
      database: "cestclair_test",
      ssl: false,
      connectionTimeoutMillis: 5000,
    });
    try {
      await client.connect();
      const result = await client.query(
        "SELECT current_setting('data_directory') AS dir, inet_server_addr() AS ip",
      );
      if (result.rows[0]?.dir !== data || result.rows[0]?.ip !== null)
        throw new Error("Unexpected cluster");
      await run(client);
    } catch (error) {
      failures.push(error);
    } finally {
      await client.end();
    }
  } catch (error) {
    failures.push(error);
  }
  // Never delete a possibly active cluster. Keep both the original and cleanup errors.
  try {
    if (attempted) execute("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(root, { recursive: true });
  } catch (error) {
    throw new AggregateError(
      [...failures, error],
      "Test cluster retained at " + root,
      { cause: error },
    );
  }
  if (failures.length > 1)
    throw new AggregateError(failures, "Test and client cleanup failed");
  if (failures.length === 1) throw failures[0];
}

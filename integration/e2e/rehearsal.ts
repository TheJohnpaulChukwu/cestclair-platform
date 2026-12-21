import { consumeNext } from "../../backend/src/job-processing/result-consumer.service.js";
import { postgresResultQueue } from "../../backend/src/job-processing/postgres-result-queue.adapter.js";
import { result } from "../../backend/tests/extraction/extraction-frame.fixtures.js";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { join, extname } from "node:path";
import { once } from "node:events";
import { createApp } from "../../backend/src/app.js";
import { passwordHash } from "../../backend/src/access/password.service.js";
import { LedgerService } from "../../backend/src/ledger/ledger.service.js";
import {
  withIsolatedLedger,
  ownerId,
} from "../../backend/tests/support/ledger-test-environment.js";
import { seedFinancialWorkspace } from "../../backend/tests/support/financial-workspace.seed.js";
function tls() {
  const dir = mkdtempSync("/tmp/cc-local-");
  try {
    const key = join(dir, "key"),
      cert = join(dir, "cert");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}
await withIsolatedLedger(async (admin, connect) => {
  const pool = connect(),
    password = randomBytes(18).toString("base64url");
  await admin.query("insert into ledger.login values($1,$2)", [
    ownerId,
    await passwordHash(password),
  ]);
  await seedFinancialWorkspace(new LedgerService(pool, ownerId));
  const syntheticResults = process.argv.includes("--synthetic-results");
  const intakeRoot =
    syntheticResults || process.argv.includes("--synthetic-intake")
      ? mkdtempSync("/tmp/cc-documents-")
      : undefined;
  const server = createServer(tls());
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("No local address");
    const host = "127.0.0.1:" + addr.port,
      origin = "https://" + host;
    const app = createApp({ pool, origin, owner: ownerId }, intakeRoot);
    if (syntheticResults) {
      // Only the disposable browser fixture simulates a reader. Never decode uploads.
      await admin.query(`create role browser_reader login;
        grant usage on schema delivery to browser_reader;
        grant execute on all functions in schema delivery to browser_reader;
        insert into delivery.worker_owners values('browser_reader','${ownerId}')`);
      const reader = connect("browser_reader");
      app.addHook("onSend", async (req, reply, payload) => {
        if (
          req.routeOptions.url === "/api/v1/imports/:id/documents/:slot" &&
          reply.statusCode === 202
        ) {
          const {
            rows: [claim],
          } = await reader.query("select * from delivery.claim()");
          const outcome =
            claim.format === "pdf"
              ? { type: "error", version: 1, code: "unreadable" }
              : result;
          const frame = Buffer.from(
            JSON.stringify({
              ...outcome,
              job: claim.job.replaceAll("-", ""),
              source: claim.source.replaceAll("-", ""),
              attempt: claim.attempt.replaceAll("-", ""),
            }),
          );
          await reader.query("select delivery.finish($1,$2,$3)", [
            claim.job,
            claim.attempt,
            frame,
          ]);
          await consumeNext(postgresResultQueue(pool));
        }
        return payload;
      });
    }
    await app.ready();
    const mime: Record<string, string> = {
      ".css": "text/css",
      ".js": "text/javascript",
      ".png": "image/png",
      ".svg": "image/svg+xml",
      ".html": "text/html; charset=utf-8",
    };
    const assets = new Map([["/", "index.html"]]);
    for (const f of readdirSync("frontend/dist/assets"))
      if (mime[extname(f)]) assets.set("/assets/" + f, "assets/" + f);
    server.on("request", (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
      );
      if (req.headers.host !== host) return res.writeHead(403).end();
      const path = req.url ?? "",
        file = assets.get(path);
      if (file && req.method === "GET")
        return res
          .writeHead(200, { "Content-Type": mime[extname(file)]! })
          .end(readFileSync(join("frontend/dist", file)));
      if (path.startsWith("/api/v1/")) return app.routing(req, res);
      res.writeHead(404).end();
    });
    console.log("Synthetic only", origin, password);
    await new Promise<void>((resolve) => {
      process.once("SIGINT", () => resolve());
      process.once("SIGTERM", () => resolve());
    });
    await app.close();
  } finally {
    server.close();
    server.closeAllConnections();
    if (intakeRoot) rmSync(intakeRoot, { recursive: true, force: true });
  }
});

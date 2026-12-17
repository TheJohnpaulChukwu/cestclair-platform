import { Refusal } from "./posting.js";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { checkSchema } from "./schema.js";
export type Access = {
  pool: pg.Pool;
  owner: string;
  origin: string;
  clock?: () => number;
};
const path = "/api/v1/session";
const cookieName = "__Host-cc";
const ttl = 7 * 86400;
const idle = 30 * 60000;
function derive(secret: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      secret,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}
export async function passwordHash(secret: string) {
  if (secret.length < 14 || secret.length > 256) throw Error("Password length");
  const salt = randomBytes(24).toString("hex");
  return salt + ":" + (await derive(secret, salt)).toString("hex");
}
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
/** Resolve only the host session cookie. Never persist or log the bearer value. */
export function sessionDigest(cookie: string | undefined) {
  const token = cookie
    ?.split(/;\s*/)
    .find((v) => v.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  return token?.length === 64 ? digest(token) : undefined;
}

/** Serialize final receipt against logout without renewing a revoked or expired session. */
export async function confirmSession(
  db: pg.PoolClient,
  owner: string,
  session: string | undefined,
  now: number,
) {
  const active = await db.query(
    "select 1 from ledger.sessions where owner=$1 and digest=$2 and issued>$3 and touched>$4 for share",
    [owner, session, now - ttl * 1000, now - idle],
  );
  if (!active.rowCount) throw new Refusal("expired");
}

/** Apply origin, session and safe diagnostics to every authenticated route. */
export function access(app: FastifyInstance, ctx: Access) {
  const { pool, owner, origin } = ctx;
  if (!origin.startsWith("https://") || new URL(origin).origin !== origin)
    throw Error("Require HTTPS origin");
  const time = ctx.clock ?? Date.now;
  const attempts = new Map<string, number[]>();
  let running = 0;
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    if (req.method !== "GET" && req.headers.origin !== origin)
      return reply.code(403).send({ code: "origin" });
    if (req.method === "POST" && req.routeOptions.url === path) return;
    const session = sessionDigest(req.headers.cookie);
    if (session) {
      const now = time();
      const result = await pool.query(
        "update ledger.sessions s set touched=case when $6 then touched else $1 end where owner=$2 and digest=$3 and issued>$4 and touched>$5 and exists(select 1 from ledger.owners where owner=$2 and not suspended) returning issued",
        [
          now,
          owner,
          session,
          now - ttl * 1000,
          now - idle,
          req.method === "GET" &&
            (req.routeOptions.url === path ||
              req.routeOptions.url?.startsWith("/api/v1/imports")),
        ],
      );
      if (result.rowCount) return;
    }
    return reply.code(401).send({ code: "expired" });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _, reply) => {
    if (error instanceof Refusal) {
      const status: Record<string, number> = {
        invalid: 422,
        range: 422,
        conflict: 409,
        paired: 409,
        closed: 409,
        denied: 403,
        missing: 404,
        size: 413,
        expired: 401,
        busy: 429,
      };
      return reply
        .code(status[error.message] ?? 503)
        .send({ code: error.message });
    }
    const code =
      error instanceof z.ZodError ? 422 : error.statusCode === 413 ? 413 : 503;
    reply.code(code).send({ code: "request" });
  });
  app.get(path, async () => ({ authenticated: true }));
  app.post(path, async (req, reply) => {
    const now = time();
    const active = (attempts.get(req.ip) ?? []).filter((t) => now - t < 60000);
    if (active.length >= 5 || running >= 2)
      return reply.code(429).send({ code: "wait" });
    if (attempts.size >= 256) attempts.delete(attempts.keys().next().value!);
    attempts.set(req.ip, [...active, now]);
    running++;
    try {
      await checkSchema(pool);
      const { password } = z
        .strictObject({ password: z.string().min(1).max(256) })
        .parse(req.body);
      const hash = (
        await pool.query(
          "select hash from ledger.login join ledger.owners using(owner) where owner=$1 and not suspended",
          [owner],
        )
      ).rows[0]?.hash as string | undefined;
      const [salt, key] = hash?.split(":") ?? [];
      if (
        !salt ||
        !key ||
        !timingSafeEqual(await derive(password, salt), Buffer.from(key, "hex"))
      )
        return reply.code(401).send({ code: "denied" });
      attempts.delete(req.ip);
      const token = randomBytes(32).toString("hex");
      await pool.query(
        "delete from ledger.sessions where touched<=$1 or issued<=$2",
        [now - idle, now - ttl * 1000],
      );
      await pool.query("insert into ledger.sessions values($1,$2,$3,$3)", [
        owner,
        digest(token),
        now,
      ]);
      return reply
        .header(
          "Set-Cookie",
          cookieName +
            "=" +
            token +
            "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" +
            ttl,
        )
        .send({ authenticated: true });
    } finally {
      running--;
    }
  });
  app.delete(path, async (req, reply) => {
    await pool.query(
      "delete from ledger.sessions where owner=$1 and digest=$2",
      [owner, sessionDigest(req.headers.cookie)],
    );
    return reply
      .header(
        "Set-Cookie",
        cookieName + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
      )
      .code(204)
      .send();
  });
}

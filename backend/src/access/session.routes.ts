import { Refusal } from "../common/refusal.error.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  authenticate,
  revokeSession,
  ttlSeconds,
} from "./session.repository.js";
import {
  type Access,
  cookieName,
  sessionDigest,
  login,
} from "./session.service.js";

const path = "/api/v1/session";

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
      const passive =
        req.method === "GET" &&
        (req.routeOptions.url === path ||
          req.routeOptions.url?.startsWith("/api/v1/imports") === true);
      if (await authenticate(pool, owner, session, now, passive)) return;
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
      const token = await login(ctx, req.body, now);
      if (!token) return reply.code(401).send({ code: "denied" });
      attempts.delete(req.ip);
      return reply
        .header(
          "Set-Cookie",
          cookieName +
            "=" +
            token +
            "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" +
            ttlSeconds,
        )
        .send({ authenticated: true });
    } finally {
      running--;
    }
  });
  app.delete(path, async (req, reply) => {
    await revokeSession(pool, owner, sessionDigest(req.headers.cookie));
    return reply
      .header(
        "Set-Cookie",
        cookieName + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
      )
      .code(204)
      .send();
  });
}

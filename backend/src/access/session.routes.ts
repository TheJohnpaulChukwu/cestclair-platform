import { OperationRejectedError } from "../common/operation-rejected.error.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  authenticate,
  revokeSession,
  sessionLifetimeSeconds,
} from "./session.repository.js";
import {
  type OwnerContext,
  cookieName,
  sessionDigest,
  login,
} from "./session.service.js";

const sessionPath = "/api/v1/session";

/** Apply origin, session and safe diagnostics to every authenticated route. */
export function registerSessionRoutes(
  app: FastifyInstance,
  ownerContext: OwnerContext,
) {
  const { pool, owner, origin } = ownerContext;
  if (!origin.startsWith("https://") || new URL(origin).origin !== origin)
    throw Error("Require HTTPS origin");
  const time = ownerContext.clock ?? Date.now;
  const loginAttemptsByIp = new Map<string, number[]>();
  let activeLogins = 0;
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    if (req.method !== "GET" && req.headers.origin !== origin)
      return reply.code(403).send({ code: "origin" });
    if (req.method === "POST" && req.routeOptions.url === sessionPath) return;
    const sessionHash = sessionDigest(req.headers.cookie);
    if (sessionHash) {
      const now = time();
      const isPassivePoll =
        req.method === "GET" &&
        (req.routeOptions.url === sessionPath ||
          req.routeOptions.url?.startsWith("/api/v1/imports") === true);
      if (await authenticate(pool, owner, sessionHash, now, isPassivePoll))
        return;
    }
    return reply.code(401).send({ code: "expired" });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _, reply) => {
    if (error instanceof OperationRejectedError) {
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
  app.get(sessionPath, async () => ({ authenticated: true }));
  app.post(sessionPath, async (req, reply) => {
    const now = time();
    const recentAttempts = (loginAttemptsByIp.get(req.ip) ?? []).filter(
      (t) => now - t < 60000,
    );
    if (recentAttempts.length >= 5 || activeLogins >= 2)
      return reply.code(429).send({ code: "wait" });
    if (loginAttemptsByIp.size >= 256)
      loginAttemptsByIp.delete(loginAttemptsByIp.keys().next().value!);
    loginAttemptsByIp.set(req.ip, [...recentAttempts, now]);
    activeLogins++;
    try {
      const token = await login(ownerContext, req.body, now);
      if (!token) return reply.code(401).send({ code: "denied" });
      loginAttemptsByIp.delete(req.ip);
      return reply
        .header(
          "Set-Cookie",
          cookieName +
            "=" +
            token +
            "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" +
            sessionLifetimeSeconds,
        )
        .send({ authenticated: true });
    } finally {
      activeLogins--;
    }
  });
  app.delete(sessionPath, async (req, reply) => {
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

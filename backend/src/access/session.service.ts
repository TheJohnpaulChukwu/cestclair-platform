import { z } from "zod";
import { checkSchema } from "../infrastructure/database/schema.migrations.js";
import type pg from "pg";
import { createHash, randomBytes } from "node:crypto";
import { matchesPassword } from "./password.service.js";
import {
  findActiveOwnerPasswordHash,
  saveSession,
} from "./session.repository.js";

export type OwnerContext = {
  pool: pg.Pool;
  owner: string;
  origin: string;
  clock?: () => number;
};
export const cookieName = "__Host-cc";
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

/** Return the bearer token only after the database has recorded its digest. */
export async function login(
  ownerContext: OwnerContext,
  input: unknown,
  now: number,
) {
  await checkSchema(ownerContext.pool);
  const { password } = z
    .strictObject({ password: z.string().min(1).max(256) })
    .parse(input);
  const passwordHash = await findActiveOwnerPasswordHash(
    ownerContext.pool,
    ownerContext.owner,
  );
  if (!(await matchesPassword(password, passwordHash))) return null;
  const token = randomBytes(32).toString("hex");
  await saveSession(ownerContext.pool, ownerContext.owner, digest(token), now);
  return token;
}

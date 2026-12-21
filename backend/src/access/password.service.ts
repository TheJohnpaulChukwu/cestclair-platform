import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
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

/** Create a salted scrypt verifier for a new password. */
export async function passwordHash(secret: string) {
  if (secret.length < 14 || secret.length > 256) throw Error("Password length");
  const salt = randomBytes(24).toString("hex");
  return salt + ":" + (await derive(secret, salt)).toString("hex");
}

/** Compare the stored verifier in constant time for a valid salt and key. */
export async function matchesPassword(
  password: string,
  hash: string | undefined,
) {
  const [salt, key] = hash?.split(":") ?? [];
  if (!salt || !key) return false;
  return timingSafeEqual(await derive(password, salt), Buffer.from(key, "hex"));
}

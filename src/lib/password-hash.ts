import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// OWASP's scrypt settings with 32 MB of memory. They are stored with each hash, so they can be
// raised later without breaking saved passwords.
const N = 2 ** 15;
const R = 8;
const P = 3;
const LENGTH = 32;

function derive(password: string, salt: Buffer, n: number, r: number, p: number) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize("NFKC"),
      salt,
      LENGTH,
      { N: n, r, p, maxmem: 256 * n * r },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

// Made on first use: Workers allow no random values while the code is loading.
let nobody: string | undefined;

/** With no saved hash it does the same work, so the time taken does not reveal who has an account. */
export async function passwordMatches(password: string, saved: string | undefined) {
  const [, n, r, p, salt, key] = (
    saved ?? (nobody ??= await hashPassword(randomBytes(16).toString("hex")))
  ).split("$");
  const actual = await derive(password, Buffer.from(salt, "base64url"), +n, +r, +p);
  return timingSafeEqual(actual, Buffer.from(key, "base64url")) && saved !== undefined;
}

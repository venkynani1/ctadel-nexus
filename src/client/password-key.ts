import { scryptAsync } from "@noble/hashes/scrypt.js";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";

/**
 * scrypt on the person's own device, with the same settings as before: 32 MB of memory and three
 * rounds. The server compares only a SHA-256 of the result, so a stolen copy of the database gives
 * nothing that signs in, and guessing costs as much as it always did.
 */
const SETTINGS = "scrypt$32768$8$3";

const toBase64Url = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function derive(password: string, kdf: string) {
  const [, n, r, p, salt] = kdf.split("$");
  // A server that asked for less would make passwords easy to guess.
  if (+n < 32768 || +r < 8 || +p < 3 || +n > 2 ** 20) throw new Error("Unexpected settings");
  return scryptAsync(password.normalize("NFKC"), fromBase64Url(salt), {
    N: +n,
    r: +r,
    p: +p,
    dkLen: 32,
  });
}
export const deriveKey = async (password: string, kdf: string) =>
  bytesToHex(await derive(password, kdf));

export async function hashPassword(password: string) {
  const kdf = `${SETTINGS}$${toBase64Url(randomBytes(16))}`;
  return `${kdf}$${toBase64Url(await derive(password, kdf))}`;
}

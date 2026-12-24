import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encryption for keys saved in the app. The encryption key itself lives only in the environment:
 * either 32 random bytes in base64, or any random text of at least 40 characters.
 */
function key(): Buffer | null {
  const text = process.env.CREDENTIALS_KEY?.trim() ?? "";
  if (/^[A-Za-z0-9+/]{43}=$/.test(text)) return Buffer.from(text, "base64");
  return text.length >= 40 ? createHash("sha256").update(text).digest() : null;
}

function requireKey(): Buffer {
  const found = key();
  if (!found) throw new Error("CREDENTIALS_KEY must be at least 40 random characters.");
  return found;
}

export const canEncrypt = () => key() !== null;

/** `context` ties the result to its purpose, so it cannot be swapped with another stored key. */
export function encrypt(text: string, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", requireKey(), iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decrypt(data: Buffer, context: string): string {
  const decipher = createDecipheriv("aes-256-gcm", requireKey(), data.subarray(0, 12))
    .setAAD(Buffer.from(context))
    .setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

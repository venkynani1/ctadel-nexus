import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Encryption for keys saved in the app. The encryption key itself lives only in the environment. */
function key(): Buffer {
  const raw = Buffer.from(process.env.CREDENTIALS_KEY ?? "", "base64");
  if (raw.length !== 32) throw new Error("CREDENTIALS_KEY must be 32 random bytes in base64.");
  return raw;
}

export const canEncrypt = () =>
  Buffer.from(process.env.CREDENTIALS_KEY ?? "", "base64").length === 32;

/** `context` ties the result to its purpose, so it cannot be swapped with another stored key. */
export function encrypt(text: string, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decrypt(data: Buffer, context: string): string {
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12))
    .setAAD(Buffer.from(context))
    .setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

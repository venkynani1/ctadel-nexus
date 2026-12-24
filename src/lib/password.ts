import { randomInt } from "node:crypto";
import { z } from "zod";

export const newPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(72, "Use 72 characters or fewer.")
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), "Include at least one letter and one number.");

/** A temporary password without look-alike characters, e.g. "hKpt-9wRm-Xc4q-Tz7n". */
export function temporaryPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const pick = (set: string) => set[randomInt(set.length)];
  const chars = Array.from({ length: 16 }, (_, i) => pick(i % 4 === 2 ? digits : letters));
  return chars.join("").replace(/(.{4})(?=.)/g, "$1-");
}

"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { withSystem, withUser } from "@/lib/db";
import { newPassword } from "@/lib/password";
import { hashPassword } from "@/lib/password-hash";
import { checkPassword, startSession } from "@/lib/session";
import type { FormState } from "@/lib/utils";

const input = z
  .object({
    current: z.string().min(1, "Enter your current password.").max(200),
    password: newPassword,
    repeat: z.string(),
  })
  .refine((v) => v.password === v.repeat, "The new passwords do not match.")
  .refine((v) => v.password !== v.current, "Choose a password you have not just used.");

export async function changePassword(_: FormState, data: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const parsed = input.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const [limit] = await withSystem(
    (tx) => tx`select hit_rate_limit(${`password:${user.id}`}, 8, '15 minutes') as ok`,
  );
  if (!limit.ok) return { error: "Too many attempts. Wait 15 minutes and try again." };

  if (!(await checkPassword(user.email, parsed.data.current)))
    return { error: "The current password is not correct." };

  const hash = await hashPassword(parsed.data.password);
  await withUser(user.id, async (tx) => {
    await tx`select set_password(${user.id}, ${hash})`; // Also signs out every device.
    await tx`select write_audit('password_changed', 'session', ${user.id}, '{}')`;
  });
  await startSession(user.id);
  if (user.mustChangePassword) redirect("/dashboard");
  return { success: "Password changed. Other devices have been signed out." };
}

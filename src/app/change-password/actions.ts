"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { withSystem, withUser } from "@/lib/db";
import { newPassword } from "@/lib/password";
import { adminClient, passwordCheckClient, sessionClient } from "@/lib/supabase/server";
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

  const check = passwordCheckClient();
  const { error: wrong } = await check.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.current,
  });
  if (wrong) return { error: "The current password is not correct." };

  const { error } = await adminClient().auth.admin.updateUserById(user.id, {
    password: parsed.data.password,
  });
  if (error) {
    console.error("password change failed", error);
    return { error: "The password could not be changed. Try again." };
  }
  await withUser(user.id, async (tx) => {
    await tx`select mark_password_changed()`;
    await tx`select write_audit('password_changed', 'session', ${user.id}, '{}')`;
  });

  // Sign out everywhere else, then keep this visitor signed in with the new password.
  await check.auth.signOut({ scope: "global" });
  await (
    await sessionClient()
  ).auth.signInWithPassword({
    email: user.email,
    password: parsed.data.password,
  });
  if (user.mustChangePassword) redirect("/dashboard");
  return { success: "Password changed. Other devices have been signed out." };
}

"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withSystem, withUser } from "@/lib/db";
import { sessionClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/utils";

const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(200),
});
const REJECTED = { error: "The email or password is not correct, or the account is inactive." };

export async function signIn(_: FormState, data: FormData): Promise<FormState> {
  const parsed = credentials.safeParse(Object.fromEntries(data));
  if (!parsed.success) return REJECTED;
  const { email, password } = parsed.data;

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const [limits] = await withSystem(
    (tx) => tx`select hit_rate_limit(${`login:${ip}`}, 50, '15 minutes') as by_ip,
                      hit_rate_limit(${`login:${ip}:${email}`}, 8, '15 minutes') as by_account`,
  );
  if (!limits.by_ip || !limits.by_account)
    return { error: "Too many attempts. Wait 15 minutes and try again." };

  const supabase = await sessionClient();
  const { data: session, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !session.user) {
    await withSystem(
      (tx) => tx`select write_audit('login_failed', 'session', null, ${tx.json({ email })})`,
    );
    return REJECTED;
  }
  const active = await withUser(session.user.id, async (tx) => {
    const [row] = await tx`select 1 from profiles where id = ${session.user.id} and is_active`;
    if (row) await tx`select write_audit('login', 'session', ${session.user.id}, '{}')`;
    return Boolean(row);
  });
  if (!active) {
    await supabase.auth.signOut({ scope: "local" });
    return REJECTED;
  }
  redirect("/dashboard");
}

export async function signOut() {
  await (await sessionClient()).auth.signOut({ scope: "local" });
  redirect("/login");
}

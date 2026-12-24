"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { ACTIONS, PERMISSION_AREAS, type Area } from "@/lib/modules";
import { temporaryPassword } from "@/lib/password";
import { adminClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/utils";

const role = z.enum(["super_admin", "admin", "viewer"]);
const AREAS = Object.keys(PERMISSION_AREAS) as Area[];

/** Turns the database's own guard messages into form errors. Anything else is a fault. */
function guardMessage(error: unknown): string {
  const e = error as { code?: string; message?: string };
  if ((e.code === "42501" || e.code === "P0001") && e.message)
    return e.message.startsWith("new row violates") || e.message.startsWith("permission denied")
      ? "You do not have permission to do this."
      : `${e.message}.`;
  throw error;
}

export async function createUser(_: FormState, data: FormData): Promise<FormState> {
  const actor = await requirePermission("administration", "create");
  const parsed = z
    .object({
      fullName: z.string().trim().min(1).max(120),
      email: z
        .email()
        .max(254)
        .transform((v) => v.toLowerCase()),
      role,
    })
    .safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: "Enter a full name, a valid email and a role." };
  const { fullName, email, role: roleKey } = parsed.data;
  if (roleKey === "super_admin" && actor.roleKey !== "super_admin")
    return { error: "Only a Super Admin can create a Super Admin." };

  const password = temporaryPassword();
  const auth = adminClient().auth.admin;
  const { data: created, error } = await auth.createUser({ email, password, email_confirm: true });
  if (error || !created.user) {
    if (error?.code === "email_exists") return { error: "A user with this email already exists." };
    console.error("user creation failed", error);
    return { error: "The user could not be created. Try again." };
  }
  const id = created.user.id;
  try {
    await withUser(
      actor.id,
      (tx) => tx`insert into profiles ${tx({ id, email, full_name: fullName, role_key: roleKey })}`,
    );
  } catch (cause) {
    await auth.deleteUser(id); // Do not leave a sign-in without a profile behind.
    return { error: guardMessage(cause) };
  }
  revalidatePath("/administration");
  return {
    success: `${fullName} can sign in with the temporary password ${password} and must change it. Copy it now: it is not shown again.`,
  };
}

export async function updateUser(userId: string, _: FormState, data: FormData): Promise<FormState> {
  const actor = await requirePermission("administration", "edit");
  const id = z.uuid().parse(userId);
  const parsed = z
    .object({
      fullName: z.string().trim().min(1).max(120),
      role,
      active: z.enum(["true", "false"]).transform((v) => v === "true"),
    })
    .safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: "Enter a full name, a role and a status." };
  const { fullName, role: roleKey, active } = parsed.data;
  try {
    const rows = await withUser(
      actor.id,
      (
        tx,
      ) => tx`update profiles set full_name = ${fullName}, role_key = ${roleKey}, is_active = ${active}
                 where id = ${id} returning id`,
    );
    if (!rows.length) return { error: "This user no longer exists." };
  } catch (cause) {
    return { error: guardMessage(cause) };
  }
  // The profile check already blocks an inactive user. The ban also stops new sign-ins.
  const { error } = await adminClient().auth.admin.updateUserById(id, {
    ban_duration: active ? "none" : "876000h",
  });
  if (error) console.error("sign-in status update failed", error);
  revalidatePath("/", "layout");
  return { success: "User saved." };
}

export async function resetPassword(userId: string): Promise<FormState> {
  const actor = await requirePermission("administration", "edit");
  const id = z.uuid().parse(userId);
  if (id === actor.id) return { error: "Change your own password under Settings." };
  const password = temporaryPassword();
  const name = await withUser(actor.id, async (tx) => {
    const [target] = await tx`select full_name, role_key from profiles where id = ${id}`;
    if (!target || (target.role_key === "super_admin" && actor.roleKey !== "super_admin"))
      return null;
    await tx`update profiles set must_change_password = true where id = ${id}`;
    await tx`select write_audit('password_reset', 'profiles', ${id}, '{}')`;
    return target.full_name as string;
  });
  if (!name) return { error: "Only a Super Admin can reset a Super Admin's password." };
  const { error } = await adminClient().auth.admin.updateUserById(id, { password });
  if (error) {
    console.error("password reset failed", error);
    return { error: "The password could not be reset. Try again." };
  }
  return {
    success: `Temporary password for ${name}: ${password}. Copy it now: it is not shown again.`,
  };
}

/** Saves one user's exceptions. "role" means follow the role, so no row is kept. */
export async function saveOverrides(
  userId: string,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const actor = await requirePermission("administration", "manage");
  const id = z.uuid().parse(userId);
  const rows = AREAS.flatMap((module) =>
    ACTIONS.flatMap((action) => {
      const value = data.get(`${module}.${action}`);
      return value === "allow" || value === "deny"
        ? [{ user_id: id, module, action, granted: value === "allow" }]
        : [];
    }),
  );
  try {
    await withUser(actor.id, async (tx) => {
      // Touch only what changed, so the audit log records real changes.
      const current =
        await tx`select module, action, granted from user_permissions where user_id = ${id}`;
      for (const c of current) {
        if (!rows.some((r) => r.module === c.module && r.action === c.action))
          await tx`delete from user_permissions
                   where user_id = ${id} and module = ${c.module} and action = ${c.action}`;
      }
      for (const r of rows) {
        const before = current.find((c) => c.module === r.module && c.action === r.action);
        if (before?.granted === r.granted) continue;
        await tx`insert into user_permissions ${tx(r)}
                 on conflict (user_id, module, action)
                 do update set granted = excluded.granted, updated_at = now()`;
      }
    });
  } catch (cause) {
    return { error: guardMessage(cause) };
  }
  revalidatePath("/", "layout");
  return { success: "Permissions saved." };
}

export async function saveRole(roleKey: string, _: FormState, data: FormData): Promise<FormState> {
  const actor = await requirePermission("administration", "manage");
  const key = z.enum(["admin", "viewer"]).parse(roleKey);
  try {
    await withUser(actor.id, async (tx) => {
      const current = await tx`select module, action from role_permissions where role_key = ${key}`;
      for (const area of AREAS) {
        for (const action of ACTIONS) {
          const wanted = data.get(`${area}.${action}`) === "on";
          const has = current.some((c) => c.module === area && c.action === action);
          if (wanted && !has)
            await tx`insert into role_permissions ${tx({ role_key: key, module: area, action })}`;
          if (!wanted && has)
            await tx`delete from role_permissions
                     where role_key = ${key} and module = ${area} and action = ${action}`;
        }
      }
    });
  } catch (cause) {
    return { error: guardMessage(cause) };
  }
  revalidatePath("/", "layout");
  return { success: "Role saved." };
}

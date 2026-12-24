"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { databaseMessage } from "@/lib/form-error";
import { CHECKED_ACTIONS, PERMISSION_ROWS as AREAS } from "@/lib/modules";
import { temporaryPassword } from "@/lib/password";
import { hashPassword } from "@/lib/password-hash";
import type { FormState } from "@/lib/utils";

const role = z.enum(["super_admin", "admin", "viewer"]);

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
  const hash = await hashPassword(password);
  try {
    await withUser(actor.id, async (tx) => {
      const id = randomUUID();
      await tx`insert into profiles ${tx({ id, email, full_name: fullName, role_key: roleKey })}`;
      await tx`select set_password(${id}, ${hash})`;
    });
  } catch (cause) {
    if ((cause as { constraint_name?: string }).constraint_name === "profiles_email_key")
      return { error: "A user with this email already exists." };
    return { error: databaseMessage(cause) };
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
    return { error: databaseMessage(cause) };
  }
  revalidatePath("/", "layout");
  return { success: "User saved." };
}

export async function resetPassword(userId: string): Promise<FormState> {
  const actor = await requirePermission("administration", "edit");
  const id = z.uuid().parse(userId);
  if (id === actor.id) return { error: "Change your own password under Settings." };
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  const name = await withUser(actor.id, async (tx) => {
    const [target] = await tx`select full_name, role_key from profiles where id = ${id}`;
    if (!target || (target.role_key === "super_admin" && actor.roleKey !== "super_admin"))
      return null;
    await tx`select set_password(${id}, ${hash})`;
    await tx`select write_audit('password_reset', 'profiles', ${id}, '{}')`;
    return target.full_name as string;
  });
  if (!name) return { error: "Only a Super Admin can reset a Super Admin's password." };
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
    CHECKED_ACTIONS[module].flatMap((action) => {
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
        const offered = AREAS.some(
          (a) => a === c.module && (CHECKED_ACTIONS[a] as readonly string[]).includes(c.action),
        );
        if (offered && !rows.some((r) => r.module === c.module && r.action === c.action))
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
    return { error: databaseMessage(cause) };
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
        for (const action of CHECKED_ACTIONS[area]) {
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
    return { error: databaseMessage(cause) };
  }
  revalidatePath("/", "layout");
  return { success: "Role saved." };
}

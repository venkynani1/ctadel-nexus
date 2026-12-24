import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { withUser } from "./db";
import { sessionClient } from "./supabase/server";
import type { Action, Area, Permissions } from "./modules";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  roleKey: string;
  roleName: string;
  mustChangePassword: boolean;
  permissions: Permissions;
};

/** The signed-in, active user, or null. Verified with the auth server on every request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const { data } = await (await sessionClient()).auth.getUser();
  const id = data.user?.id;
  if (!id) return null;

  return withUser(id, async (tx) => {
    const [profile] = await tx`
      select p.email, p.full_name, p.role_key, r.name as role_name, p.must_change_password
      from profiles p join roles r on r.key = p.role_key
      where p.id = ${id} and p.is_active`;
    if (!profile) return null;
    const granted = await tx`
      select module, action from permissions where has_permission(module, action)`;
    return {
      id,
      email: profile.email,
      fullName: profile.full_name,
      roleKey: profile.role_key,
      roleName: profile.role_name,
      mustChangePassword: profile.must_change_password,
      permissions: new Set(granted.map((g) => `${g.module}.${g.action}` as `${Area}.${Action}`)),
    };
  });
});

/** For pages and actions. A temporary password must be replaced before anything else. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return user;
}

export function can(user: CurrentUser, area: Area, action: Action) {
  return user.permissions.has(`${area}.${action}`);
}

export async function requirePermission(area: Area, action: Action): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user, area, action)) redirect("/no-access");
  return user;
}

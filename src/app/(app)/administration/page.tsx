import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { ActionForm, Field, SelectField } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { createUser } from "./actions";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const actor = await requirePermission("administration", "view");
  const { users, roles } = await withUser(actor.id, async (tx) => ({
    users: await tx`
      select p.id, p.full_name, p.email, p.is_active, p.must_change_password, r.name as role_name,
             (select count(*)::int from user_permissions u where u.user_id = p.id) as exceptions
      from profiles p join roles r on r.key = p.role_key
      order by p.is_active desc, lower(p.full_name)`,
    roles: await tx`select key, name, description from roles order by sort_order`,
  }));
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1fr_22rem]">
      <Card className="relative overflow-x-auto p-0">
        <table className="w-full text-left">
          <caption className="sr-only">Users</caption>
          <thead className="bg-navy-800 text-white">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-line">
                <td className="px-4 py-3">
                  <Link
                    href={`/administration/users/${u.id}`}
                    className="font-bold text-blue-600 underline-offset-2 hover:underline"
                  >
                    {u.full_name}
                  </Link>
                  <span className="block text-sm text-muted">{u.email}</span>
                </td>
                <td className="px-4 py-3">
                  {u.role_name}
                  {u.exceptions > 0 && (
                    <span className="block text-sm text-muted">
                      {u.exceptions} permission {u.exceptions === 1 ? "exception" : "exceptions"}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {!u.is_active ? (
                    <Badge tone="bad">Inactive</Badge>
                  ) : u.must_change_password ? (
                    <Badge tone="warn">Temporary password</Badge>
                  ) : (
                    <Badge tone="good">Active</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {can(actor, "administration", "create") && (
        <Card>
          <CardTitle className="mb-4">Add a user</CardTitle>
          <ActionForm action={createUser} submit="Add user" pendingLabel="Adding…" resetOnSuccess>
            <Field label="Full name" name="fullName" maxLength={120} autoComplete="off" required />
            <Field label="Email" name="email" type="email" autoComplete="off" required />
            <SelectField label="Role" name="role" defaultValue="viewer">
              {roles
                .filter((r) => r.key !== "super_admin" || actor.roleKey === "super_admin")
                .map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
            </SelectField>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardTitle } from "@/components/ui/card";
import { ActionForm, Field, SelectField } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { ACTIONS, CHECKED_ACTIONS, PERMISSION_AREAS, PERMISSION_ROWS } from "@/lib/modules";
import { formatDateTime } from "@/lib/utils";
import { resetPassword, saveOverrides, updateUser } from "../../actions";

export const metadata: Metadata = { title: "User" };

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("administration", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { user, roles, overrides, roleGrants } = await withUser(actor.id, async (tx) => {
    const [found] = await tx`select * from profiles where id = ${id}`;
    return {
      user: found,
      roles: await tx`select key, name from roles order by sort_order`,
      overrides:
        await tx`select module, action, granted from user_permissions where user_id = ${id}`,
      roleGrants:
        await tx`select module, action from role_permissions where role_key = ${found?.role_key ?? ""}`,
    };
  });
  if (!user) notFound();

  const isSuper = user.role_key === "super_admin";
  const actorIsSuper = actor.roleKey === "super_admin";
  const editable = can(actor, "administration", "edit") && (!isSuper || actorIsSuper);
  const valueOf = (module: string, action: string) => {
    const row = overrides.find((o) => o.module === module && o.action === action);
    return row ? (row.granted ? "allow" : "deny") : "role";
  };
  const fromRole = (module: string, action: string) =>
    roleGrants.some((g) => g.module === module && g.action === action);

  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>{user.full_name}</CardTitle>
          <p className="mb-4 text-muted">
            {user.email}. Added {formatDateTime(user.created_at)}.
          </p>
          {editable ? (
            <ActionForm
              action={updateUser.bind(null, id)}
              submit="Save user"
              pendingLabel="Saving…"
            >
              <Field
                label="Full name"
                name="fullName"
                defaultValue={user.full_name}
                maxLength={120}
                required
              />
              <SelectField label="Role" name="role" defaultValue={user.role_key}>
                {roles
                  .filter((r) => r.key !== "super_admin" || actorIsSuper)
                  .map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.name}
                    </option>
                  ))}
              </SelectField>
              <SelectField label="Status" name="active" defaultValue={String(user.is_active)}>
                <option value="true">Active</option>
                <option value="false">Inactive, cannot sign in</option>
              </SelectField>
            </ActionForm>
          ) : (
            <p>You can view this user but not change them.</p>
          )}
        </Card>
        {editable && actor.id !== id && (
          <Card>
            <CardTitle className="mb-2">Reset password</CardTitle>
            <p className="mb-4 text-muted">
              Creates a temporary password to share with {user.full_name}. The current password
              stops working.
            </p>
            <ActionForm
              action={resetPassword.bind(null, id)}
              submit="Reset password"
              pendingLabel="Resetting…"
              variant="danger"
            />
          </Card>
        )}
      </div>

      <Card>
        <CardTitle className="mb-1">Permission exceptions</CardTitle>
        {isSuper ? (
          <p className="text-muted">A Super Admin always has full access.</p>
        ) : !actorIsSuper ? (
          <p className="text-muted">Only a Super Admin can change permissions.</p>
        ) : (
          <>
            <p className="mb-4 text-muted">
              Leave a setting on its role value unless this person needs something different.
            </p>
            <ActionForm
              action={saveOverrides.bind(null, id)}
              submit="Save permissions"
              pendingLabel="Saving…"
            >
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-3xl text-left">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="py-2 pr-3">Area</th>
                      {ACTIONS.map((a) => (
                        <th key={a} className="px-1 py-2 capitalize">
                          {a}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {PERMISSION_ROWS.map((area) => ({ area, name: PERMISSION_AREAS[area] })).map(
                      ({ area, name }) => (
                        <tr key={area} className="border-b border-line">
                          <th scope="row" className="py-2 pr-3 font-normal">
                            {name}
                          </th>
                          {ACTIONS.map((action) => (
                            <td key={action} className="px-1 py-2">
                              {CHECKED_ACTIONS[area].includes(action) && (
                                <select
                                  name={`${area}.${action}`}
                                  aria-label={`${name}: ${action}`}
                                  defaultValue={valueOf(area, action)}
                                  className="h-9 w-full rounded border border-line bg-white px-1 has-[option:checked:not([value=role])]:border-blue-600 has-[option:checked:not([value=role])]:bg-tint-100"
                                >
                                  <option value="role">
                                    Role: {fromRole(area, action) ? "yes" : "no"}
                                  </option>
                                  <option value="allow">Allow</option>
                                  <option value="deny">Deny</option>
                                </select>
                              )}
                            </td>
                          ))}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </ActionForm>
          </>
        )}
      </Card>
    </div>
  );
}

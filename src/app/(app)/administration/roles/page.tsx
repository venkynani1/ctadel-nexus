import type { Metadata } from "next";
import { Card, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { ACTIONS, CHECKED_ACTIONS, PERMISSION_AREAS, PERMISSION_ROWS } from "@/lib/modules";
import { saveRole } from "../actions";

export const metadata: Metadata = { title: "Role permissions" };

export default async function RolesPage() {
  const actor = await requirePermission("administration", "view");
  const editable = actor.roleKey === "super_admin";
  const { roles, grants } = await withUser(actor.id, async (tx) => ({
    roles: await tx`select key, name, description from roles order by sort_order`,
    grants: await tx`select role_key, module, action from role_permissions`,
  }));
  const has = (role: string, module: string, action: string) =>
    grants.some((g) => g.role_key === role && g.module === module && g.action === action);

  return (
    <div className="space-y-5">
      {roles.map((role) => (
        <Card key={role.key}>
          <CardTitle>{role.name}</CardTitle>
          <p className="mb-3 text-muted">{role.description}.</p>
          {role.key === "super_admin" ? (
            <p>Always has every permission. This cannot be changed.</p>
          ) : (
            <RoleForm editable={editable} action={saveRole.bind(null, role.key)}>
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-xl text-left">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="py-2 pr-3">Area</th>
                      {ACTIONS.map((a) => (
                        <th key={a} className="px-3 py-2 text-center capitalize">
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
                            <td key={action} className="px-3 py-2 text-center">
                              {CHECKED_ACTIONS[area].includes(action) && (
                                <input
                                  type="checkbox"
                                  name={`${area}.${action}`}
                                  aria-label={`${role.name}, ${name}: ${action}`}
                                  defaultChecked={has(role.key, area, action)}
                                  disabled={!editable}
                                  className="size-5 accent-blue-600"
                                />
                              )}
                            </td>
                          ))}
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </RoleForm>
          )}
        </Card>
      ))}
    </div>
  );
}

function RoleForm({
  editable,
  action,
  children,
}: {
  editable: boolean;
  action: React.ComponentProps<typeof ActionForm>["action"];
  children: React.ReactNode;
}) {
  if (!editable) return children;
  return (
    <ActionForm action={action} submit="Save role" pendingLabel="Saving…">
      {children}
    </ActionForm>
  );
}

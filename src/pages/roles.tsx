import type { PageProps } from "@/client/page";
import { Card, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { ACTIONS, CHECKED_ACTIONS, PERMISSION_AREAS, PERMISSION_ROWS } from "@/lib/modules";
import { action } from "@/client/api";

export const title = "Role permissions";

type Data = {
  roles: { key: string; name: string; description: string }[];
  grants: { role_key: string; module: string; action: string }[];
};

export default function RolesPage({ data: { roles, grants }, user: actor }: PageProps<Data>) {
  const editable = actor.roleKey === "super_admin";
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
            <RoleForm editable={editable} action={action("save-role", { id: role.key })}>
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
                    {PERMISSION_ROWS.map((area) => ({ area, label: PERMISSION_AREAS[area] })).map(
                      ({ area, label }) => (
                        <tr key={area} className="border-b border-line">
                          <th scope="row" className="py-2 pr-3 font-normal">
                            {label}
                          </th>
                          {ACTIONS.map((name) => (
                            <td key={name} className="px-3 py-2 text-center">
                              {CHECKED_ACTIONS[area].includes(name) && (
                                <input
                                  type="checkbox"
                                  name={`${area}.${name}`}
                                  aria-label={`${role.name}, ${label}: ${name}`}
                                  defaultChecked={has(role.key, area, name)}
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

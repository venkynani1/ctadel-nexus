import type { PageProps } from "@/client/page";
import { Link } from "@/client/router";
import { Card, CardTitle } from "@/components/ui/card";
import { ActionForm, Field, SelectField } from "@/components/ui/form";
import { can } from "@/lib/modules";
import { ACTIONS, CHECKED_ACTIONS, PERMISSION_AREAS, PERMISSION_ROWS } from "@/lib/modules";
import { formatDateTime } from "@/lib/utils";
import { action } from "@/client/api";
import { resetPassword } from "@/client/passwords";
import { Missing } from "@/components/missing";
import { auditActor, describeAudit, type AuditEntry } from "@/lib/audit";

export const title = "User";

type Data = {
  user: {
    full_name: string;
    email: string;
    role_key: string;
    is_active: boolean;
    created_at: string;
  } | null;
  roles: { key: string; name: string }[];
  overrides: { module: string; action: string; granted: boolean }[];
  roleGrants: { module: string; action: string }[];
  sessions: { started_at: string; last_seen_at: string }[];
  activity: AuditEntry[];
};

export default function UserPage({ data, user: actor, id }: PageProps<Data>) {
  const { user, roles, overrides, roleGrants, sessions, activity } = data;
  if (!user) return <Missing />;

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
              action={action("update-user", { id })}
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
              action={resetPassword(id)}
              submit="Reset password"
              pendingLabel="Resetting…"
              variant="danger"
            />
          </Card>
        )}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-2">Signed-in devices</CardTitle>
          {sessions.length === 0 ? (
            <p className="text-muted">Not signed in on any device.</p>
          ) : (
            <ul className="mb-4 divide-y divide-line">
              {sessions.map((s, i) => (
                <li key={i} className="py-2">
                  Signed in {formatDateTime(s.started_at)}
                  <span className="block text-sm text-muted">
                    Last used {formatDateTime(s.last_seen_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {editable && sessions.length > 0 && (
            <ActionForm
              action={action("revoke-sessions", { id })}
              submit="Sign out on every device"
              pendingLabel="Signing out…"
              variant="outline"
            />
          )}
        </Card>
        <Card>
          <CardTitle className="mb-2">Recent activity</CardTitle>
          {activity.length === 0 ? (
            <p className="text-muted">Nothing has been logged yet.</p>
          ) : (
            <ol className="divide-y divide-line">
              {activity.map((a) => (
                <li key={a.id} className="py-2 break-words">
                  <span className="font-bold">{auditActor(a)}</span> {describeAudit(a)}
                  <time className="block text-sm text-muted" dateTime={a.occurred_at}>
                    {formatDateTime(a.occurred_at)}
                  </time>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3">
            <Link
              href={`/administration/audit?${new URLSearchParams({ q: user.email })}`}
              className="text-blue-600 hover:underline"
            >
              All activity
            </Link>
          </p>
        </Card>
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
              action={action("save-overrides", { id })}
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

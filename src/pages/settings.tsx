import { action } from "@/client/api";
import type { PageProps } from "@/client/page";
import { PasswordForm } from "@/components/password-form";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";

export const title = "Settings";

export default function SettingsPage({ user }: PageProps) {
  return (
    <>
      <PageHeader title="Settings" description="Your account details and password." />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-4">Profile</CardTitle>
          <ActionForm action={action("save-name")} submit="Save name" pendingLabel="Saving…">
            <Field
              label="Full name"
              name="fullName"
              defaultValue={user.fullName}
              maxLength={120}
              required
            />
            <Field
              label="Email"
              value={user.email}
              readOnly
              hint="A Super Admin manages sign-in emails."
            />
          </ActionForm>
        </Card>
        <Card>
          <CardTitle className="mb-4">Password</CardTitle>
          <PasswordForm />
        </Card>
      </div>
    </>
  );
}

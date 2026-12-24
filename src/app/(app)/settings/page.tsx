import type { Metadata } from "next";
import { PasswordForm } from "@/components/password-form";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { requireUser } from "@/lib/auth";
import { updateName } from "./actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Settings" description="Your account details and password." />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-4">Profile</CardTitle>
          <ActionForm action={updateName} submit="Save name" pendingLabel="Saving…">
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

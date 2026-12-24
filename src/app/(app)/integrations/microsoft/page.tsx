import type { Metadata } from "next";
import { BackLink } from "@/components/back-link";
import { CopyText } from "@/components/copy-text";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { requirePermission } from "@/lib/auth";
import { callbackUrl, integrationStatus, type AppConfig } from "@/lib/microsoft/app";
import { removeRegistration, saveRegistration } from "../actions";

export const metadata: Metadata = { title: "Microsoft app registration" };

const ACCESS = [
  {
    value: "selected",
    name: "Only sites that IT approves (recommended)",
    text: "Permission Sites.Selected. A SharePoint administrator approves this app for your site.",
  },
  {
    value: "all",
    name: "Every site your account can edit",
    text: "Permission Sites.ReadWrite.All. Simpler to set up, but much wider.",
  },
];

export default async function RegistrationPage() {
  await requirePermission("integrations", "manage");
  const { microsoft } = await integrationStatus();
  const config = microsoft.config as Partial<AppConfig>;
  return (
    <>
      <BackLink />
      <PageHeader
        title="Microsoft app registration"
        description="Tells Microsoft which app is asking. Your administrator creates it in the Entra admin center."
      />
      <div className="max-w-3xl space-y-5">
        <Card className="space-y-4">
          <CardTitle>For your administrator</CardTitle>
          <p>
            Register a <strong>single tenant</strong> app of type <strong>Web</strong> with this
            redirect address. Add the delegated Microsoft Graph permissions{" "}
            <strong>offline_access</strong>, <strong>openid</strong>, <strong>profile</strong>, one
            of the two SharePoint permissions below, and <strong>Files.ReadWrite</strong> if you use
            OneDrive.
          </p>
          <CopyText label="Redirect address" text={callbackUrl()} />
        </Card>
        <Card>
          <CardTitle className="mb-4">Details from the registration</CardTitle>
          <ActionForm action={saveRegistration} submit="Save" pendingLabel="Saving…">
            <Field
              label="Directory (tenant) ID"
              name="tenantId"
              defaultValue={config.tenantId}
              autoComplete="off"
              required
            />
            <Field
              label="Application (client) ID"
              name="clientId"
              defaultValue={config.clientId}
              autoComplete="off"
              required
            />
            <Field
              label="Client secret"
              name="clientSecret"
              type="password"
              autoComplete="off"
              hint={
                microsoft.hint
                  ? `Saved, ends in ${microsoft.hint}. Leave blank to keep it.`
                  : "The Value, not the Secret ID. It is encrypted and never shown again."
              }
            />
            <fieldset className="space-y-3">
              <legend className="mb-1 font-bold text-navy-800">SharePoint access</legend>
              {ACCESS.map((a) => (
                <label key={a.value} className="flex gap-3">
                  <input
                    type="radio"
                    name="siteAccess"
                    value={a.value}
                    defaultChecked={(config.siteAccess ?? "selected") === a.value}
                    className="mt-1 size-5 shrink-0 accent-blue-600"
                  />
                  <span>
                    <span className="block">{a.name}</span>
                    <span className="block text-sm text-muted">{a.text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </ActionForm>
          {microsoft.hint && (
            <p className="mt-4 text-sm text-muted">
              After you change the SharePoint access, connect SharePoint again.
            </p>
          )}
        </Card>
        {microsoft.hint && (
          <Card>
            <CardTitle className="mb-2">Remove the registration</CardTitle>
            <p className="mb-4 text-muted">
              Deletes the secret and both Microsoft sign-ins from this app. Files in Microsoft stay.
            </p>
            <ActionForm
              action={removeRegistration}
              submit="Remove"
              pendingLabel="Removing…"
              variant="danger"
            />
          </Card>
        )}
      </div>
    </>
  );
}

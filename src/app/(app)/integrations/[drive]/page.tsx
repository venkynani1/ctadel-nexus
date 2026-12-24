import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { ConnectionFacts, StatusBadge } from "@/components/integration-status";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { requirePermission } from "@/lib/auth";
import { DRIVES, integrationStatus, isDriveKey, type DriveConfig } from "@/lib/microsoft/app";
import { chooseSite, connect, disconnect, testConnection } from "../actions";

export const maxDuration = 60;
type Props = { params: Promise<{ drive: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { drive } = await params;
  return { title: isDriveKey(drive) ? DRIVES[drive].name : "Integrations" };
}

export default async function DrivePage({ params }: Props) {
  await requirePermission("integrations", "manage");
  const { drive: key } = await params;
  if (!isDriveKey(key)) notFound();
  const status = await integrationStatus();
  const i = status[key];
  const { name } = DRIVES[key];
  const { site } = i.config as DriveConfig;
  const registered = Boolean(status.microsoft.hint);
  const signedIn = i.status !== "not_connected";
  const ready = i.status === "connected" && (key === "onedrive" || Boolean(site));
  return (
    <>
      <BackLink />
      <PageHeader
        title={name}
        description={
          key === "sharepoint"
            ? "Choose the site where the team keeps its training files."
            : "Uses the OneDrive of the person who connects it."
        }
      />
      <div className="max-w-3xl space-y-5">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <CardTitle>Connection</CardTitle>
            <StatusBadge status={i.status} />
          </div>
          <ConnectionFacts i={i} />
          {registered ? (
            <div className="mt-4 flex flex-wrap items-start gap-3">
              <ActionForm
                action={connect.bind(null, key)}
                submit={signedIn ? "Sign in again" : `Connect ${name}`}
                pendingLabel="Opening Microsoft…"
                variant={signedIn && i.status === "connected" ? "outline" : "primary"}
              />
              {signedIn && (
                <>
                  <ActionForm
                    action={testConnection.bind(null, key)}
                    submit="Test connection"
                    pendingLabel="Testing…"
                    variant="outline"
                  />
                  <ActionForm
                    action={disconnect.bind(null, key)}
                    submit="Disconnect"
                    pendingLabel="Disconnecting…"
                    variant="danger"
                  />
                </>
              )}
            </div>
          ) : (
            <p className="mt-4">
              <Link href="/integrations/microsoft" className={buttonVariants()}>
                Set up the app registration first
              </Link>
            </p>
          )}
        </Card>
        {key === "sharepoint" && i.status === "connected" && (
          <Card>
            <CardTitle className="mb-2">Site</CardTitle>
            <p className="mb-4 break-words text-muted">
              {site ? `${site.name}, ${site.url}` : "No site is chosen yet."}
            </p>
            <ActionForm action={chooseSite} submit="Use this site" pendingLabel="Checking…">
              <Field
                label="Site address"
                name="address"
                defaultValue={site?.url}
                placeholder="https://yourcompany.sharepoint.com/sites/Training"
                hint="Open the site in your browser and copy its address. The site ID from your administrator works too."
                required
              />
            </ActionForm>
          </Card>
        )}
        {ready && (
          <Card>
            <CardTitle className="mb-2">Folders and files</CardTitle>
            <p className="mb-4 text-muted">
              Choose where new files are saved, pick a master workbook, or upload and download
              files.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href={`/integrations/${key}/files`} className={buttonVariants()}>
                Browse {name}
              </Link>
              {key === "sharepoint" && (
                <Link href="/integrations/forms" className={buttonVariants({ variant: "outline" })}>
                  Set up Forms
                </Link>
              )}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

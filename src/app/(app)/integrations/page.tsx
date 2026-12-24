import type { Metadata } from "next";
import Link from "next/link";
import { ConnectionFacts, Facts, Problem, StatusBadge } from "@/components/integration-status";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { integrationStatus, type DriveConfig } from "@/lib/microsoft/app";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Integrations" };
type Props = { searchParams: Promise<{ problem?: string | string[] }> };

export default async function IntegrationsPage({ searchParams }: Props) {
  const user = await requirePermission("integrations", "view");
  const manage = can(user, "integrations", "manage");
  const { problem } = await searchParams;
  const [i, { forms, folders, waiting }] = await Promise.all([
    integrationStatus(),
    withUser(user.id, async (tx) => ({
      forms: await tx`select name from forms_connections where active order by name`,
      folders: await tx`select purpose from storage_locations`,
      waiting: (
        await tx`select count(*) filter (where status = 'failed')::int as failed,
                        count(*) filter (where status <> 'failed')::int as open
                 from file_copies where status <> 'saved'`
      )[0],
    })),
  ]);
  const registered = Boolean(i.microsoft.hint);
  const site = (i.sharepoint.config as DriveConfig).site;
  const open = (href: string, text: string) => (
    <p className="mt-4">
      <Link href={href} className={buttonVariants({ variant: "outline" })}>
        {text}
      </Link>
    </p>
  );
  const head = (title: string, badge: React.ReactNode) => (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <CardTitle>{title}</CardTitle>
      {badge}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Integrations"
        description="Microsoft Forms, SharePoint, OneDrive and the AI provider."
      />
      {problem === "expired" && (
        <p role="alert" className="mb-5 rounded-lg bg-bad-tint px-4 py-3 text-bad">
          That Microsoft sign-in took too long or was started somewhere else. Connect again.
        </p>
      )}
      {!registered && (
        <p className="mb-5 rounded-lg bg-warn-tint px-4 py-3 text-warn">
          Microsoft services need an app registration from your organization first.{" "}
          {manage ? (
            <Link href="/integrations/microsoft" className="font-bold underline">
              Set it up
            </Link>
          ) : (
            "A Super Admin can set it up."
          )}
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Card>
          {head("SharePoint", <StatusBadge status={i.sharepoint.status} />)}
          <p className="mb-3 text-muted">
            {site ? `Site: ${site.name}` : "Stores files and master workbooks for the team."}
          </p>
          <ConnectionFacts i={i.sharepoint} />
          {manage && open("/integrations/sharepoint", "Set up SharePoint")}
        </Card>
        <Card>
          {head("OneDrive", <StatusBadge status={i.onedrive.status} />)}
          <p className="mb-3 text-muted">Stores files in one person&apos;s own OneDrive.</p>
          <ConnectionFacts i={i.onedrive} />
          {manage && open("/integrations/onedrive", "Set up OneDrive")}
        </Card>
        <Card>
          {head("Microsoft Forms", <StatusBadge status={i.microsoft_forms.status} />)}
          <p className="mb-3 text-muted">
            Power Automate copies each response to a SharePoint list, and this app reads the list.
          </p>
          <Facts
            facts={[
              ["Forms", forms.map((f) => f.name).join(", ") || "None"],
              ["Account", "The one connected to SharePoint"],
              [
                "Last success",
                i.microsoft_forms.last_success_at
                  ? formatDateTime(i.microsoft_forms.last_success_at)
                  : "None yet",
              ],
            ]}
          />
          <Problem text={i.microsoft_forms.last_error} />
          {manage && open("/integrations/forms", "Set up Forms")}
        </Card>
        <Card>
          {head("External AI", <StatusBadge status={i.ai.status} />)}
          <p className="mb-3 text-muted">Reads requirements and tidies participant comments.</p>
          <Facts
            facts={[
              ["Model", String(i.ai.config.model ?? "None")],
              [
                "Last success",
                i.ai.last_success_at ? formatDateTime(i.ai.last_success_at) : "None yet",
              ],
            ]}
          />
          <Problem text={i.ai.last_error} />
          {can(user, "administration", "view") && open("/administration/ai", "Set up AI")}
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle className="mb-2">Storage and synchronization</CardTitle>
          <p>
            {folders.length === 0
              ? "Generated files are kept in this app only."
              : `${folders.length} of 3 kinds of files are also copied to Microsoft.`}
            {waiting.open > 0 && ` ${waiting.open} waiting to be copied.`}
          </p>
          <Problem
            text={
              waiting.failed > 0
                ? `${waiting.failed} ${waiting.failed === 1 ? "file was" : "files were"} not copied. The next synchronization tries again.`
                : null
            }
          />
          <div className="flex flex-wrap gap-3">
            {open("/integrations/storage", "Open storage and sync")}
            {manage && open("/integrations/microsoft", "App registration")}
          </div>
        </Card>
      </div>
    </>
  );
}

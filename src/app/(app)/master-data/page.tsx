import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { UploadForm } from "@/components/upload-form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";
import { restoreVersion, uploadWorkbook } from "./actions";

export const metadata: Metadata = { title: "Master Data Management" };

const STATUS: Record<string, [string, "good" | "warn" | "neutral" | "bad"]> = {
  preview: ["Waiting for confirmation", "warn"],
  applied: ["Imported", "neutral"],
  rejected: ["Not imported", "neutral"],
  failed: ["Failed", "bad"],
};

export default async function MasterDataPage() {
  const user = await requirePermission("master_data", "view");
  const manage = can(user, "master_data", "manage");
  const mayDownload = manage || can(user, "master_data", "export");
  const { versions, missing } = await withUser(user.id, async (tx) => ({
    versions: await tx`
      select v.id, v.version_no, v.file_name, v.status, v.is_active, v.created_at, p.full_name as person
      from workbook_versions v join master_workbooks w on w.id = v.workbook_id
      left join profiles p on p.id = v.uploaded_by
      where w.kind = 'ctadel_metrics' order by v.version_no desc limit 100`,
    missing: await tx`
      select b.course_title from source_records r join training_batches b on b.id = r.batch_id
      where r.missing_since_version is not null order by lower(b.course_title) limit 100`,
  }));
  const active = versions.find((v) => v.is_active);

  return (
    <>
      <PageHeader
        title="Master Data Management"
        description="Upload the latest workbook, check what changes, then confirm."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>CTaDel Metrics</CardTitle>
          <p className="mb-4 text-muted">
            {active
              ? `Active: version ${active.version_no}, ${active.file_name}, uploaded ${formatDateTime(active.created_at)}.`
              : "No version is active yet."}
          </p>
          {manage ? (
            <UploadForm
              action={uploadWorkbook}
              label="Latest Metrics workbook"
              submit="Compare with current data"
              pendingLabel="Reading the workbook…"
              hint="Excel .xlsx, up to 4 MB. You see every change before anything is saved."
            />
          ) : (
            <p>Only people who manage master data can upload a workbook.</p>
          )}
        </Card>
        <Card>
          <CardTitle>Training Requirement Status</CardTitle>
          <p className="text-muted">
            This import arrives in Phase 4, with the monthly reports. The two workbooks stay
            separate.
          </p>
        </Card>
        {missing.length > 0 && (
          <Card className="min-w-0 lg:col-span-2">
            <CardTitle>No longer in the Metrics workbook</CardTitle>
            <p className="mb-3 text-muted">These trainings are kept. Imports never delete.</p>
            <ul className="list-disc pl-5">
              {missing.map((m, i) => (
                <li key={i}>{m.course_title}</li>
              ))}
            </ul>
          </Card>
        )}
        <Card className="min-w-0 lg:col-span-2">
          <CardTitle className="mb-3">Upload history</CardTitle>
          {versions.length === 0 ? (
            <EmptyState>No workbook has been uploaded yet.</EmptyState>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-2xl text-left">
                <thead>
                  <tr>
                    {["Version", "File", "Uploaded", "Status", ""].map((h) => (
                      <th key={h} className="pr-4 pb-2">
                        {h || <span className="sr-only">Actions</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v) => {
                    const [label, tone] = v.is_active
                      ? (["Active", "good"] as const)
                      : (STATUS[v.status] ?? [v.status, "neutral"]);
                    return (
                      <tr key={v.id} className="border-t border-line align-top">
                        <td className="py-3 pr-4">
                          <Link
                            href={`/master-data/${v.id}`}
                            className="font-bold text-blue-600 hover:underline"
                          >
                            Version {v.version_no}
                          </Link>
                        </td>
                        <td className="py-3 pr-4 break-words">
                          {mayDownload ? (
                            <a
                              href={`/master-data/${v.id}/file`}
                              className="text-blue-600 hover:underline"
                            >
                              {v.file_name}
                            </a>
                          ) : (
                            v.file_name
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          {formatDateTime(v.created_at)}
                          <span className="block text-sm text-muted">{v.person}</span>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge tone={tone}>{label}</Badge>
                        </td>
                        <td className="py-3">
                          {manage && v.status === "applied" && !v.is_active && (
                            <ActionForm
                              action={restoreVersion.bind(null, v.id)}
                              submit="Restore"
                              pendingLabel="Comparing…"
                              variant="outline"
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

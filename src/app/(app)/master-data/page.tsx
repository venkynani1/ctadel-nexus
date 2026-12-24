import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/form";
import { UploadForm } from "@/components/upload-form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { restoreVersion, uploadWorkbook } from "./actions";

export const metadata: Metadata = { title: "Master Data" };

const STATUS: Record<string, [string, "good" | "warn" | "neutral" | "bad"]> = {
  preview: ["Waiting for confirmation", "warn"],
  applied: ["Imported", "neutral"],
  rejected: ["Not imported", "neutral"],
  failed: ["Failed", "bad"],
};

const BOXES: { kind: WorkbookKind; text: string }[] = [
  { kind: "requirement_status", text: "The source of the monthly and annual reports." },
  { kind: "ctadel_metrics", text: "Participants, attendance and feedback scores." },
];

export default async function MasterDataPage() {
  const user = await requirePermission("master_data", "view");
  const manage = can(user, "master_data", "manage");
  const mayDownload = manage || can(user, "master_data", "export");
  const { versions, missing } = await withUser(user.id, async (tx) => ({
    versions: await tx`
      select v.id, v.version_no, v.file_name, v.status, v.is_active, v.created_at, w.kind,
             p.full_name as person
      from workbook_versions v join master_workbooks w on w.id = v.workbook_id
      left join profiles p on p.id = v.uploaded_by
      order by v.created_at desc limit 200`,
    missing: await tx`
      select b.course_title, w.kind from source_records r join training_batches b on b.id = r.batch_id
      join master_workbooks w on w.id = r.workbook_id
      where r.missing_since_version is not null order by w.kind, lower(b.course_title) limit 200`,
  }));

  return (
    <>
      <PageHeader
        title="Master Data"
        description="Upload the latest workbook, check what changes, then confirm."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        {BOXES.map(({ kind, text }) => {
          const active = versions.find((v) => v.kind === kind && v.is_active);
          return (
            <Card key={kind}>
              <CardTitle>{WORKBOOK_NAMES[kind]}</CardTitle>
              <p className="mb-2">{text}</p>
              <p className="mb-4 text-muted">
                {active
                  ? `Active: version ${active.version_no}, ${active.file_name}, uploaded ${formatDateTime(active.created_at)}.`
                  : "No version is active yet."}
              </p>
              {manage ? (
                <UploadForm
                  action={uploadWorkbook.bind(null, kind)}
                  label={`Latest ${WORKBOOK_NAMES[kind]} workbook`}
                  submit="Compare with current data"
                  pendingLabel="Reading the workbook…"
                  hint="Excel .xlsx, up to 4 MB. You see every change before anything is saved."
                />
              ) : (
                <p>Only people who manage master data can upload a workbook.</p>
              )}
            </Card>
          );
        })}
        {can(user, "attendance", "view") && (
          <Card className="min-w-0">
            <CardTitle>Attendance</CardTitle>
            <p className="mb-4 text-muted">
              The attendance lists of the CTaDel Metrics workbook, beside the training they belong
              to.
            </p>
            <Link href="/master-data/attendance" className={buttonVariants({ variant: "outline" })}>
              Open attendance
            </Link>
          </Card>
        )}
        <Card className="min-w-0">
          <CardTitle>Accounts</CardTitle>
          <p className="mb-4 text-muted">
            Join different spellings of one account, and add logos for the PowerPoint report.
          </p>
          <Link href="/master-data/accounts" className={buttonVariants({ variant: "outline" })}>
            Open accounts
          </Link>
        </Card>
        {missing.length > 0 && (
          <Card className="min-w-0 lg:col-span-2">
            <CardTitle>No longer in the workbooks</CardTitle>
            <p className="mb-3 text-muted">
              These trainings are kept, but reports do not count them.
            </p>
            <details>
              <summary className="cursor-pointer text-accent">Show {missing.length}</summary>
              <ul className="mt-2 list-disc pl-5">
                {missing.map((m, i) => (
                  <li key={i}>
                    {m.course_title}{" "}
                    <span className="text-muted">({WORKBOOK_NAMES[m.kind as WorkbookKind]})</span>
                  </li>
                ))}
              </ul>
            </details>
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
                    {["Workbook", "File", "Uploaded", "Status", ""].map((h) => (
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
                            {WORKBOOK_NAMES[v.kind as WorkbookKind]}, version {v.version_no}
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

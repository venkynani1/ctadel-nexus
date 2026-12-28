import { useState } from "react";
import type { PageProps } from "@/client/page";
import { Link } from "@/client/router";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { ActionForm, Message } from "@/components/ui/form";
import { UploadForm } from "@/components/upload-form";
import { can } from "@/lib/modules";
import { formatDateTime } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook-names";
import { downloadWorkbook, restoreVersion, uploadWorkbook } from "@/client/files";

export const title = "Master Data";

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

type Data = {
  versions: {
    id: string;
    version_no: number;
    file_name: string;
    status: string;
    is_active: boolean;
    created_at: string;
    kind: WorkbookKind;
    person: string | null;
  }[];
  missing: { course_title: string; kind: WorkbookKind }[];
};

export default function MasterDataPage({ data: { versions, missing }, user }: PageProps<Data>) {
  const manage = can(user, "master_data", "manage");
  const mayDownload = manage || can(user, "master_data", "export");
  const [failed, setFailed] = useState<string | null>(null);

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
                  action={uploadWorkbook(kind)}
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
          {failed && <Message state={{ error: failed }} />}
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
                            <button
                              type="button"
                              onClick={() => {
                                setFailed(null);
                                downloadWorkbook(v.id).catch((e: Error) => setFailed(e.message));
                              }}
                              className="cursor-pointer text-left text-blue-600 hover:underline"
                            >
                              {v.file_name}
                            </button>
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
                              action={restoreVersion(v.id, v.kind)}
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

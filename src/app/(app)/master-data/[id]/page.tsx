import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { cn, formatDateTime } from "@/lib/utils";
import { isDate, WORKBOOK_NAMES, type Cells, type WorkbookKind } from "@/lib/workbook";
import type { ImportSummary } from "@/lib/workbook-import";
import { confirmImport, rejectImport } from "../actions";

export const metadata: Metadata = { title: "Workbook version" };

type Change = {
  id: string;
  change_type: string;
  sheet_name: string;
  row_number: number | null;
  before_cells: Cells | null;
  after_cells: Cells | null;
  issues: string[];
};
const title = (c: Change) => {
  const cells = c.after_cells ?? c.before_cells;
  return String(cells?.Course_Title ?? cells?.["Training Name"] ?? "").trim();
};
/** The list of new trainings: heading, then the column that holds it on each kind of sheet. */
const COLUMNS: [string, string[]][] = [
  ["Account or location", ["Account Name/ Source_Request", "Unit/Account", "Location"]],
  ["Trainer", ["Trainer Name", "Trainer"]],
  ["Start", ["Course_Start_Date", "Start Date"]],
  ["End", ["Course_End_Date", "End Date"]],
  ["Status", ["Status"]],
];
const show = (v: unknown) => (v === null || v === undefined ? "blank" : String(v));

export default async function VersionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("master_data", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { version, changes } = await withUser(user.id, async (tx) => ({
    version: (
      await tx`
        select v.version_no, v.file_name, v.status, v.is_active, v.created_at, w.kind, r.id as run, r.summary, r.error
        from workbook_versions v join master_workbooks w on w.id = v.workbook_id
        left join import_runs r on r.version_id = v.id
        where v.id = ${id} order by r.created_at desc limit 1`
    )[0],
    changes: await tx<Change[]>`
      select c.id, c.change_type, c.sheet_name, c.row_number, c.before_cells, c.after_cells, c.issues
      from import_changes c join import_runs r on r.id = c.import_run_id
      where r.version_id = ${id} order by c.sheet_name, c.row_number nulls last limit 5000`,
  }));
  if (!version) notFound();
  const s = version.summary as ImportSummary;
  const open = version.status === "preview";
  const of = (type: string) => changes.filter((c) => c.change_type === type);
  const flagged = changes.filter((c) => c.issues.length > 0 && c.change_type !== "ambiguous");
  const saves = s.new + s.modified;

  return (
    <>
      <PageHeader
        title={`${WORKBOOK_NAMES[version.kind as WorkbookKind]}, version ${version.version_no}`}
        description={`${version.file_name}, uploaded ${formatDateTime(version.created_at)}`}
      />
      <p className="mb-5">
        <Link href="/master-data" className="text-blue-600 hover:underline">
          Back to Master Data Management
        </Link>
      </p>
      <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5">
        {(
          [
            ["New", s.new],
            ["Changed", s.modified],
            ["Unchanged", s.unchanged],
            ["No longer in the file", s.possible_deletion],
            ["Left out, needs a fix", s.ambiguous + s.untitled.length],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end bg-white px-5 py-4">
            <dt className="text-muted">{label}</dt>
            <dd className="text-3xl font-bold text-navy-800">{value}</dd>
          </div>
        ))}
      </dl>

      {open ? (
        <Card className="mb-5">
          <CardTitle>Nothing is saved yet</CardTitle>
          <p className="mb-4 text-muted">
            {s.possible_deletion > 0
              ? "Trainings that are no longer in the file stay on record and are listed as missing."
              : "Check the lists below, then confirm."}
          </p>
          {can(user, "master_data", "manage") && (
            <div className="flex flex-wrap gap-3">
              <ActionForm
                action={confirmImport.bind(null, id)}
                submit={saves ? `Import ${saves} trainings` : "Make this the active version"}
                pendingLabel="Importing…"
              />
              <ActionForm
                action={rejectImport.bind(null, id)}
                submit="Do not import"
                pendingLabel="Closing…"
                variant="outline"
              />
            </div>
          )}
        </Card>
      ) : (
        <p className="mb-5 rounded-lg bg-tint-100 px-4 py-3">
          {version.status === "applied"
            ? version.is_active
              ? "This version is imported and active."
              : "This version was imported earlier. A newer one is active now."
            : "This version was not imported."}
        </p>
      )}

      <div className="space-y-5">
        {(s.ambiguous > 0 || s.untitled.length > 0) && (
          <Card>
            <CardTitle className="mb-3">Left out until the sheet is fixed</CardTitle>
            <ul className="list-disc space-y-1 pl-5">
              {s.untitled.length > 0 && (
                <li>
                  The title is blank: {s.untitled.map((u) => `${u.sheet} row ${u.row}`).join(", ")}.
                </li>
              )}
              {of("ambiguous").map((c) => (
                <li key={c.id}>
                  <span className="font-bold">{title(c)}</span>, {c.sheet_name} row {c.row_number}.{" "}
                  {c.issues[0]}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {s.notes.length > 0 && (
          <Card>
            <CardTitle className="mb-3">Not imported</CardTitle>
            {s.notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
          </Card>
        )}
        {s.attendance && (
          <Card>
            <CardTitle className="mb-3">Attendance</CardTitle>
            <p>{s.attendance}</p>
          </Card>
        )}
        {s.extra_columns.length > 0 && (
          <Card>
            <CardTitle>Columns the app does not use</CardTitle>
            <p>{s.extra_columns.join(", ")}. Their values are kept with each row.</p>
          </Card>
        )}
        {of("modified").length > 0 && (
          <Card>
            <CardTitle className="mb-3">Changed</CardTitle>
            <ul className="divide-y divide-line">
              {of("modified").map((c) => (
                <li key={c.id} className="py-3">
                  <p className="font-bold">{title(c)}</p>
                  <ul className="mt-1 text-sm">
                    {differences(c).map(([column, before, after]) => (
                      <li key={column}>
                        {column}: <span className="text-muted">{show(before)}</span> to{" "}
                        <span className="font-bold">{show(after)}</span>
                      </li>
                    ))}
                    {differences(c).length === 0 && <li>Back in the workbook, same details.</li>}
                  </ul>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {of("possible_deletion").length > 0 && (
          <Card>
            <CardTitle className="mb-3">No longer in the file</CardTitle>
            <ul className="list-disc pl-5">
              {of("possible_deletion").map((c) => (
                <li key={c.id}>{title(c)}</li>
              ))}
            </ul>
          </Card>
        )}
        {flagged.length > 0 && (
          <Card>
            <CardTitle>Values to check in the sheet</CardTitle>
            <p className="mb-3 text-muted">
              These rows are imported. A value that is not a usable number or date is left blank.
            </p>
            <ul className="divide-y divide-line">
              {flagged.map((c) => (
                <li key={c.id} className="py-2">
                  <span className="font-bold">{title(c)}</span>
                  <span className="block text-sm text-muted">
                    {c.sheet_name} row {c.row_number}. {c.issues.join(". ")}.
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {of("new").length > 0 && (
          <Card>
            <CardTitle className="mb-3">New trainings</CardTitle>
            <div className="relative max-h-[32rem] overflow-auto">
              <table className="w-full min-w-2xl text-left">
                <thead>
                  <tr>
                    {["Course", ...COLUMNS.map(([h]) => h), "Sheet"].map((h) => (
                      <th key={h} className="pr-4 pb-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {of("new").map((c) => (
                    <tr key={c.id} className="border-t border-line align-top">
                      <td className="py-2 pr-4">{title(c)}</td>
                      {COLUMNS.map(([heading, names]) => {
                        const value = names.map((n) => c.after_cells?.[n] ?? null).find(Boolean);
                        return (
                          <td
                            key={heading}
                            className={cn("py-2 pr-4", isDate(value) && "whitespace-nowrap")}
                          >
                            {show(value)}
                          </td>
                        );
                      })}
                      <td className="py-2">{c.sheet_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
        {saves + s.possible_deletion + s.ambiguous + s.untitled.length === 0 && (
          <Card>
            <EmptyState>Every row is the same as the active version.</EmptyState>
          </Card>
        )}
      </div>
    </>
  );
}

function differences({ before_cells, after_cells }: Change): [string, unknown, unknown][] {
  const before = before_cells ?? {};
  const after = after_cells ?? {};
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => (before[k] ?? null) !== (after[k] ?? null))
    .map((k) => [k, before[k], after[k]]);
}

import type { Metadata } from "next";
import Link from "next/link";
import { Downloads, type DocumentLink } from "@/components/downloads";
import { listParams, PAGE, Pager } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/form";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { MONTH_NAMES, monthPeriod, type Totals } from "@/lib/reports/figures";
import { reportSource, reportYears } from "@/lib/reports/source";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Training Reports" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ReportsPage({ searchParams }: Props) {
  const user = await requirePermission("training_reports", "view");
  const { page, offset } = listParams(await searchParams);
  const { source, years, runs } = await withUser(user.id, async (tx) => {
    const source = await reportSource(tx);
    return {
      source,
      years: await reportYears(tx, source),
      runs: await tx<
        {
          id: string;
          year: number;
          month: number | null;
          created_at: Date;
          person: string | null;
          totals: Totals;
          notes: number;
          files: DocumentLink[] | null;
        }[]
      >`
        select r.id, r.year, r.month, r.created_at, p.full_name as person, s.totals,
               (select count(*)::int from report_discrepancies d where d.report_run_id = r.id) as notes,
               (select json_agg(f order by f.kind) from (
                  select distinct on (kind) kind, id, file_name, created_at from documents
                  where report_run_id = r.id and archived_at is null
                  order by kind, created_at desc) f) as files
        from report_runs r join report_snapshots s on s.report_run_id = r.id
        left join profiles p on p.id = r.created_by
        where r.status = 'ready' order by r.created_at desc limit ${PAGE + 1} offset ${offset}`,
    };
  });
  const [thisYear, thisMonth] = today().split("-").map(Number);
  const choices = [...new Set([thisYear, ...years])].sort((a, b) => b - a);
  const yearField = (
    <SelectField label="Year" name="year" defaultValue={thisYear}>
      {choices.map((y) => (
        <option key={y}>{y}</option>
      ))}
    </SelectField>
  );
  const manage = can(user, "master_data", "manage");

  return (
    <>
      <PageHeader
        title="Training Reports"
        description="Monthly and annual reports in Excel and PowerPoint."
      />
      <p className="mb-5 text-muted">
        {source.version
          ? `Source: ${source.name} workbook, version ${source.version.no}, uploaded ${formatDateTime(source.version.uploadedAt)}.`
          : `The ${source.name} workbook has not been uploaded yet, so there is nothing to report.`}{" "}
        {manage && (
          <Link
            href={source.version ? "/training-reports/settings" : "/master-data"}
            className="font-bold text-blue-600 hover:underline"
          >
            {source.version ? "Report settings" : "Upload it in Master Data"}
          </Link>
        )}
      </p>
      {source.version && can(user, "training_reports", "create") && (
        <div className="mb-6 grid gap-5 lg:grid-cols-2">
          <Card>
            <CardTitle className="mb-4">Monthly report</CardTitle>
            <form action="/training-reports/review" className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <SelectField label="Month" name="month" defaultValue={thisMonth}>
                  {MONTH_NAMES.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </SelectField>
                {yearField}
              </div>
              <Button type="submit">Generate Report</Button>
            </form>
          </Card>
          <Card>
            <CardTitle className="mb-4">Annual report</CardTitle>
            <form action="/training-reports/review" className="space-y-4">
              {yearField}
              <Button type="submit">Generate Annual Report</Button>
            </form>
          </Card>
        </div>
      )}
      <h2 className="mb-3 text-lg font-bold text-navy-800">Reports made so far</h2>
      {runs.length === 0 ? (
        <Card>
          <EmptyState>No reports yet.</EmptyState>
        </Card>
      ) : (
        <ListTable caption="Reports made so far" head={["Report", "Trainings", "Made", "Files"]}>
          {runs.slice(0, PAGE).map((r) => (
            <tr key={r.id} className={rowClass}>
              <td className={cellClass}>
                <Link
                  href={`/training-reports/review?${r.month ? `month=${r.month}&` : ""}year=${r.year}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {r.month ? monthPeriod(r.year, r.month).label : `Annual ${r.year}`}
                </Link>
              </td>
              <td className={cellClass}>
                {r.totals.total}, {r.totals.completed} completed
                {r.notes > 0 && (
                  <span className="block text-sm text-muted">
                    {r.notes} {r.notes === 1 ? "check" : "checks"} noted
                  </span>
                )}
              </td>
              <td className={cellClass}>
                {formatDateTime(r.created_at)}
                <span className="block text-sm text-muted">{r.person}</span>
              </td>
              <td className={cellClass}>
                <Downloads
                  files={r.files ?? []}
                  allowed={can(user, "training_reports", "export")}
                />
              </td>
            </tr>
          ))}
        </ListTable>
      )}
      <Pager path="/training-reports" q="" page={page} more={runs.length > PAGE} />
    </>
  );
}

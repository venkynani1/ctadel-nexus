import { useEffect, useMemo, useState } from "react";
import { post } from "@/client/api";
import { makeReport } from "@/client/files";
import type { PageProps } from "@/client/page";
import { useReportData } from "@/client/report-data";
import { Loading } from "@/components/loading";
import { Link } from "@/client/router";
import { DownloadForm } from "@/components/download-form";
import { Figures } from "@/components/figures";
import { PeriodPicker } from "@/components/period-picker";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { can, type CurrentUser } from "@/lib/modules";
import { today } from "@/lib/dates";
import {
  buildReport,
  COLUMNS,
  MONTH_NAMES,
  readPeriod,
  type Period,
  type Report,
} from "@/lib/reports/figures";
import type { ReportData } from "@/lib/reports/source";

export const title = "Training Reports";

type Data = { ai: { connected: boolean } };

/** Pairs that were sent to the AI since the app was opened. Each is asked about once. */
const asked = new Set<string>();

export default function ReportsPage({ data, user, search }: PageProps<Data>) {
  const period = readPeriod(search, today());
  const [settled, setSettled] = useState(0);
  const rows = useReportData(
    true,
    useMemo(() => ({ data, settled }), [data, settled]),
  );
  // Until there is an answer, both rows of a pair count.
  const open = data.ai.connected
    ? (rows?.open ?? []).filter((p) => !asked.has(p.join())).slice(0, 40)
    : [];
  const waiting = open.length > 0;
  useEffect(() => {
    if (!waiting) return;
    let current = true;
    post("do/settle-repeats", new URLSearchParams({ pairs: JSON.stringify(open) }))
      // The report works without the AI.
      .catch(() => {})
      .finally(() => {
        open.forEach((p) => asked.add(p.join()));
        if (current) setSettled((n) => n + 1);
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `open` belongs to `rows`
  }, [waiting, rows]);
  if (!rows) return <Loading />;
  const { source, years } = rows;
  const manage = can(user, "master_data", "manage");
  return (
    <>
      <PageHeader
        title="Training Reports"
        description="Choose a month or a year, then download the report."
      />
      {source.version ? (
        <>
          <PeriodPicker
            months={MONTH_NAMES}
            years={[...new Set([period.year, Number(today().slice(0, 4)), ...years])].sort(
              (a, b) => b - a,
            )}
            month={period.month}
            year={period.year}
            loading={waiting}
          />
          {waiting ? (
            <Card>
              <EmptyState>Counting the trainings…</EmptyState>
            </Card>
          ) : (
            <PeriodReport key={period.label} user={user} period={period} rows={rows} />
          )}
        </>
      ) : (
        <Card>
          <EmptyState>
            The {source.name} workbook has not been uploaded yet.{" "}
            {manage && (
              <Link href="/master-data" className="text-blue-600 hover:underline">
                Upload it in Master Data
              </Link>
            )}
          </EmptyState>
        </Card>
      )}
      {manage && source.version && (
        <p className="mt-5">
          <Link href="/training-reports/settings" className="text-blue-600 hover:underline">
            Report settings
          </Link>
        </p>
      )}
    </>
  );
}

function PeriodReport({
  user,
  period,
  rows,
}: {
  user: CurrentUser;
  period: Period;
  rows: ReportData;
}) {
  const report = buildReport(rows.rows, period, today());
  if (!report.counted.length)
    return (
      <Card>
        <EmptyState>No training began in {period.label}.</EmptyState>
      </Card>
    );
  const left = leftOut(report);
  return (
    <div className="space-y-5">
      <Figures totals={report.totals} />
      <Card className="relative overflow-x-auto p-0">
        <table className="w-full min-w-xl text-left">
          <caption className="sr-only">Trainings by category</caption>
          <thead className="bg-navy-800 text-white">
            <tr>
              {["Category", "Total", ...Object.values(COLUMNS)].map((h) => (
                <th key={h} className="px-4 py-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.categories.map((g) => (
              <tr key={g.name} className="border-t border-line">
                <th scope="row" className="px-4 py-3">
                  {g.name}
                </th>
                {[g.total, g.completed, g.ongoing, g.scheduled, g.wip, g.cancelled].map((n, i) => (
                  <td key={i} className="px-4 py-3 tabular-nums">
                    {n}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {left && <p className="text-muted">{left}</p>}
      {can(user, "training_reports", "export") && (
        <DownloadForm
          make={makeReport}
          files={[
            { format: "powerpoint", label: "Download PowerPoint" },
            { format: "excel", label: "Download Excel" },
          ]}
        >
          <input type="hidden" name="month" value={period.month ?? "all"} />
          <input type="hidden" name="year" value={period.year} />
        </DownloadForm>
      )}
    </div>
  );
}

/** One line on what is not in the total, so nothing disappears unseen. */
function leftOut({ repeated, undated, otherStatus }: Report) {
  const parts = [
    repeated.length && `${repeated.length} entered twice`,
    undated.length && `${undated.length} without usable dates`,
    otherStatus.length && `${otherStatus.length} with a status that is not counted`,
  ].filter(Boolean);
  return parts.length
    ? `Not in the total: ${parts.join(", ")}. The Excel file lists them under Data Quality.`
    : null;
}

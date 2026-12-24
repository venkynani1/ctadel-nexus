import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DownloadForm } from "@/components/download-form";
import { Figures } from "@/components/figures";
import { PeriodPicker } from "@/components/period-picker";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { settleRepeats } from "@/lib/ai/find-repeats";
import { can, requirePermission, type CurrentUser } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import {
  buildReport,
  COLUMNS,
  MONTH_NAMES,
  readPeriod,
  type Period,
  type Report,
} from "@/lib/reports/figures";
import { reportRows, reportSource, reportYears } from "@/lib/reports/source";

export const metadata: Metadata = { title: "Training Reports" };
export const maxDuration = 60;
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ReportsPage({ searchParams }: Props) {
  const user = await requirePermission("training_reports", "view");
  const period = readPeriod(await searchParams, today());
  const { source, years } = await withUser(user.id, async (tx) => {
    const source = await reportSource(tx);
    return { source, years: await reportYears(tx, source) };
  });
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
          />
          <Suspense
            key={period.label}
            fallback={
              <Card>
                <EmptyState>Counting the trainings…</EmptyState>
              </Card>
            }
          >
            <PeriodReport user={user} period={period} />
          </Suspense>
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

async function PeriodReport({ user, period }: { user: CurrentUser; period: Period }) {
  await settleRepeats(user.id);
  const report = await withUser(user.id, async (tx) =>
    buildReport(await reportRows(tx, await reportSource(tx)), period, today()),
  );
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
          url="/training-reports/file"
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

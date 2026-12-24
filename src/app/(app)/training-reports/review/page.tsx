import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReportReview } from "@/components/report-review";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { monthPeriod, NO_CHOICES, relevantRows, yearPeriod } from "@/lib/reports/figures";
import { lastChoices, reportRows, reportSource } from "@/lib/reports/source";

export const metadata: Metadata = { title: "Check the report" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ReviewPage({ searchParams }: Props) {
  const user = await requirePermission("training_reports", "view");
  const params = await searchParams;
  const year = Number(params.year);
  const month = params.month === undefined ? null : Number(params.month);
  if (
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100 ||
    (month !== null && !(Number.isInteger(month) && month >= 1 && month <= 12))
  )
    redirect("/training-reports");
  const period = month ? monthPeriod(year, month) : yearPeriod(year);
  const { rows, last } = await withUser(user.id, async (tx) => ({
    rows: relevantRows(await reportRows(tx, await reportSource(tx)), period),
    last: (await lastChoices(tx, year)).get(month),
  }));
  return (
    <>
      <PageHeader
        title={`${month ? "Monthly" : "Annual"} report, ${period.label}`}
        description={
          month
            ? "Every training that began in this month, with its status at month end."
            : "Every training that began in this year."
        }
      />
      <p className="mb-5">
        <Link href="/training-reports" className="text-blue-600 hover:underline">
          Choose another period
        </Link>
      </p>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>No training is recorded for {period.label}.</EmptyState>
        </Card>
      ) : (
        <ReportReview
          key={period.label}
          rows={rows}
          period={period}
          initial={last ?? NO_CHOICES}
          hasEarlier={!!last}
          today={today()}
          mayCreate={can(user, "training_reports", "create")}
          mayDownload={can(user, "training_reports", "export")}
        />
      )}
    </>
  );
}

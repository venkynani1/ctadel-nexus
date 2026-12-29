import type { PageProps } from "@/client/page";
import { useReportData } from "@/client/report-data";
import { Loading } from "@/components/loading";
import { Link } from "@/client/router";
import { BarList, ColumnChart, ScoreLine } from "@/components/charts";
import { Figures } from "@/components/figures";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { can } from "@/lib/modules";
import { feedbackTrend, trainingFigures } from "@/lib/dashboard";
import { today } from "@/lib/dates";

export const title = "Dashboard";

type Data = { trend: { month: number; score: number }[] };

export default function DashboardPage({ data, user, search }: PageProps<Data>) {
  const allowed = can(user, "dashboard", "view");
  const rows = useReportData(allowed, data);
  // Someone without the dashboard still needs a landing page after signing in.
  if (!allowed)
    return (
      <>
        <PageHeader title={`Welcome, ${user.fullName}`} />
        <p>Choose a page from the menu to get started.</p>
      </>
    );
  if (!rows) return <Loading />;
  const asked = Number(search.year);
  const thisYear = Number(today().slice(0, 4));
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : thisYear;
  const training = trainingFigures(rows, year, today());
  const feedback = can(user, "training_feedback", "view") ? feedbackTrend(data.trend) : null;
  const years = [...new Set([thisYear, year, ...training.years])].sort((a, b) => b - a);
  const none = `No training is recorded for ${year} yet.`;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Trainings that ran in ${year}. One that runs into another month counts in both months.`}
      />
      {years.length > 1 && (
        <nav aria-label="Year" className="mb-4 flex gap-1">
          {years.map((y) => (
            <Link
              key={y}
              href={`/dashboard?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={buttonVariants({
                variant: y === year ? "primary" : "outline",
                size: "sm",
              })}
            >
              {y}
            </Link>
          ))}
        </nav>
      )}
      {!training.source.version && can(user, "master_data", "manage") && (
        <p className="mb-5 rounded-lg bg-warn-tint px-4 py-3 text-warn">
          The {training.source.name} workbook has not been uploaded yet.{" "}
          <Link href="/master-data" className="font-bold underline">
            Upload it in Master Data
          </Link>
        </p>
      )}
      <div className="mb-5">
        <Figures totals={training.totals} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-5">Trainings each month</CardTitle>
          {training.totals.total ? (
            <ColumnChart data={training.months} unit="Trainings" />
          ) : (
            <EmptyState>{none}</EmptyState>
          )}
        </Card>
        {feedback && (
          <Card>
            <CardTitle className="mb-5">Average feedback score</CardTitle>
            {feedback.some((p) => p.value !== null) ? (
              <ScoreLine data={feedback} unit="Average score out of 5" />
            ) : (
              <EmptyState>No feedback scores are recorded for {year} yet.</EmptyState>
            )}
          </Card>
        )}
        {(
          [
            ["Trainings by category", training.categories],
            ["Trainings by account", training.accounts],
          ] as const
        ).map(([title, data]) => (
          <Card key={title}>
            <CardTitle className="mb-5">{title}</CardTitle>
            {data.length ? <BarList data={data} /> : <EmptyState>{none}</EmptyState>}
          </Card>
        ))}
      </div>
    </>
  );
}

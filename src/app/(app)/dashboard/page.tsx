import type { Metadata } from "next";
import Link from "next/link";
import { BarList, ColumnChart, ScoreLine } from "@/components/charts";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { auditActor, describeAudit, readAudit } from "@/lib/audit";
import { can, requireUser } from "@/lib/auth";
import {
  enquiryFigures,
  feedbackFigures,
  monthlyReports,
  trainingFigures,
  vendorFigures,
} from "@/lib/dashboard";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { DOCUMENT_KINDS, readFilters, repositoryItems } from "@/lib/documents/repository";
import { MODULES, type Action, type Area } from "@/lib/modules";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

const QUICK_ACTIONS: { area: Area; label: string; href?: string; right?: Action }[] = [
  { area: "vendor_enquiry", label: "Create vendor enquiry", href: "/vendor-enquiry/new" },
  { area: "trainer_evaluation", label: "Evaluate a trainer", href: "/trainer-evaluation/new" },
  { area: "training_feedback", label: "Create feedback report", href: "/training-feedback/smart" },
  { area: "training_reports", label: "Generate a training report" },
  { area: "master_data", label: "Upload latest workbook", right: "manage" },
];

type Props = { searchParams: Promise<{ year?: string | string[] }> };

export default async function DashboardPage({ searchParams }: Props) {
  const user = await requireUser();
  // Someone without the dashboard still needs a landing page after signing in.
  if (!can(user, "dashboard", "view")) return <NoDashboard name={user.fullName} />;
  const asked = Number((await searchParams).year);
  const thisYear = Number(
    new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date()),
  );
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : thisYear;

  const { training, vendors, enquiries, feedback, reports, activity, alerts, recent } =
    await withUser(user.id, async (tx) => ({
      training: await trainingFigures(tx, year, today()),
      vendors: can(user, "vendors", "view") ? await vendorFigures(tx, year) : null,
      enquiries: can(user, "vendor_enquiry", "view") ? await enquiryFigures(tx) : null,
      feedback: can(user, "training_feedback", "view") ? await feedbackFigures(tx, year) : null,
      reports: can(user, "training_reports", "view") ? await monthlyReports(tx) : null,
      activity: can(user, "administration", "view") ? await readAudit(tx, { limit: 6 }) : null,
      recent: can(user, "documents", "view") ? await repositoryItems(tx, readFilters({}), 6) : null,
      alerts: can(user, "integrations", "view")
        ? await tx`select name from integrations where last_error is not null order by name`
        : [],
    }));

  const kpis = [
    { label: "Total vendors", value: vendors?.total },
    { label: "Active requirements", value: training.activeRequirements },
    { label: `Completed trainings, ${year}`, value: training.completed },
    { label: `Scheduled trainings, ${year}`, value: training.scheduled },
    { label: "Pending vendor responses", value: enquiries?.pending },
    { label: "Enquiries generated", value: enquiries?.generated },
    { label: "Feedback reports", value: feedback?.total },
    { label: "Monthly reports", value: reports },
  ].filter((k) => typeof k.value === "number");

  const years = [...new Set([thisYear, year, ...training.years])].sort((a, b) => b - a);
  const hasTraining = training.months.some((m) => m.value > 0);
  const none = `No training is recorded for ${year} yet.`;
  const actions = QUICK_ACTIONS.filter((a) => can(user, a.area, a.right ?? "create")).map((a) => ({
    ...a,
    def: MODULES.find((m) => m.area === a.area)!,
  }));

  return (
    <>
      <PageHeader title="Dashboard" description={`Welcome, ${user.fullName}.`} />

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

      <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="flex flex-col-reverse justify-end bg-white px-5 py-4">
            <dt className="text-muted">{k.label}</dt>
            <dd className="text-3xl font-bold text-navy-800">{k.value}</dd>
          </div>
        ))}
      </dl>

      {alerts.length > 0 && (
        <p className="mb-5 rounded-lg bg-bad-tint px-4 py-3 text-bad">
          {alerts.map((a) => a.name).join(", ")} {alerts.length === 1 ? "needs" : "need"} attention.{" "}
          <Link href="/integrations" className="font-bold underline">
            Open Integrations
          </Link>
        </p>
      )}

      {training.undated > 0 && (
        <p className="mb-5 rounded-lg bg-warn-tint px-4 py-3 text-warn">
          {training.undated} {training.undated === 1 ? "training has" : "trainings have"} missing or
          doubtful dates and {training.undated === 1 ? "is" : "are"} not counted in the yearly
          figures or charts.
        </p>
      )}

      {hasTraining && (
        <p className="mb-5 text-muted">
          Training figures come from the {training.source.name} workbook and follow the same rules
          as the reports. Feedback scores come from CTaDel Metrics.
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>Trainings active each month</CardTitle>
          <p className="mb-5 text-sm text-muted">A training counts once, in the month it began.</p>
          {hasTraining ? (
            <ColumnChart data={training.months} unit="Trainings" />
          ) : (
            <EmptyState>{none}</EmptyState>
          )}
        </Card>
        <ListCard title="Trainings by status" data={training.statuses} empty={none} />
        <ListCard title="Trainings by account" data={training.accounts} empty={none} />
        <ListCard title="Trainings by category" data={training.categories} empty={none} />
        {vendors && (
          <ListCard
            title="Trainings by vendor"
            data={vendors.engaged}
            empty={`No vendor-led training is recorded for ${year} yet.`}
          />
        )}
        {feedback && (
          <Card>
            <CardTitle className="mb-5">Average feedback score</CardTitle>
            {feedback.trend.some((p) => p.value !== null) ? (
              <ScoreLine data={feedback.trend} unit="Average score out of 5" />
            ) : (
              <EmptyState>No feedback scores are recorded for {year} yet.</EmptyState>
            )}
          </Card>
        )}
        {actions.length > 0 && (
          <Card>
            <CardTitle className="mb-3">Quick actions</CardTitle>
            <ul className="divide-y divide-line">
              {actions.map(({ area, label, href, def }) => (
                <li key={area} className="flex items-center justify-between py-2.5">
                  <Link href={href ?? def.href} className="font-bold text-blue-600 hover:underline">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {recent && (
          <Card>
            <CardTitle className="mb-3">Recent documents and enquiries</CardTitle>
            {recent.length === 0 ? (
              <EmptyState>No documents yet.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {recent.map((r) => (
                  <li key={r.id} className="break-words">
                    <Link
                      href={`/documents?${new URLSearchParams({ q: r.name.slice(0, 100) })}`}
                      className="text-blue-600 hover:underline"
                    >
                      {r.name}
                    </Link>
                    <span className="block text-sm text-muted">
                      {DOCUMENT_KINDS[r.kind]}, {formatDateTime(r.created_at)}
                      {r.person && `, ${r.person}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {activity && (
          <Card>
            <CardTitle className="mb-3">Recent activity</CardTitle>
            {activity.length === 0 ? (
              <EmptyState>Nothing has happened yet.</EmptyState>
            ) : (
              <ol className="space-y-3">
                {activity.map((row) => (
                  <li key={row.id} className="break-words">
                    <span className="font-bold">{auditActor(row)}</span> {describeAudit(row)}
                    <time
                      className="block text-sm text-muted"
                      dateTime={row.occurred_at.toISOString()}
                    >
                      {formatDateTime(row.occurred_at)}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

function ListCard({
  title,
  data,
  empty,
}: {
  title: string;
  data: { label: string; value: number }[];
  empty: string;
}) {
  return (
    <Card>
      <CardTitle className="mb-5">{title}</CardTitle>
      {data.length ? <BarList data={data} /> : <EmptyState>{empty}</EmptyState>}
    </Card>
  );
}

function NoDashboard({ name }: { name: string }) {
  return (
    <>
      <PageHeader title={`Welcome, ${name}`} />
      <p>Choose a page from the menu to get started.</p>
    </>
  );
}

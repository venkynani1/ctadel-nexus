import type { Metadata } from "next";
import Link from "next/link";
import { listParams, PAGE, Pager, SearchBox } from "@/components/pager";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "Report from Metrics" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function SmartSearchPage({ searchParams }: Props) {
  const user = await requirePermission("training_feedback", "create");
  const { q, page, like, offset } = listParams(await searchParams);
  const rows = await withUser(
    user.id,
    (tx) => tx`
      select b.id, b.course_title, b.trainer_name, b.start_date::text, b.end_date::text, b.source_status,
             b.nominated, b.feedback_admin::float as admin, b.feedback_material::float as material,
             b.feedback_trainer::float as trainer, b.overall_rating::float as overall, a.name as account,
             (select count(*)::int from training_feedback f where f.batch_id = b.id) as reports
      from training_batches b left join account_names a on a.id = b.account_id
      where b.source = 'ctadel_metrics' and b.archived_at is null
        and (${q} = '' or b.course_title ilike ${like} or b.trainer_name ilike ${like} or a.name ilike ${like})
      order by b.start_date desc nulls last, b.course_title limit ${PAGE + 1} offset ${offset}`,
  );
  const value = (v: number | null) => v ?? "–";
  return (
    <>
      <PageHeader
        title="Report from Metrics"
        description="Find the training and choose the exact batch. Batches are never combined."
      />
      <div className="mb-5 flex">
        <SearchBox
          q={q}
          label="Search trainings"
          placeholder="Search by course, trainer or account"
        />
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>
            {q ? (
              "No training matches your search."
            ) : can(user, "master_data", "manage") ? (
              <>
                No Metrics data yet.{" "}
                <Link href="/master-data" className="text-blue-600 hover:underline">
                  Import the workbook
                </Link>{" "}
                first.
              </>
            ) : (
              "No Metrics data yet. Ask a Super Admin to import the workbook."
            )}
          </EmptyState>
        </Card>
      ) : (
        <ListTable
          caption="Trainings in the Metrics workbook"
          head={["Course", "Trainer", "Dates", "Status", "Nominated", "Scores"]}
        >
          {rows.slice(0, PAGE).map((r) => (
            <tr key={r.id} className={rowClass}>
              <td className={cellClass}>
                <Link
                  href={`/training-feedback/smart/${r.id}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {r.course_title}
                </Link>
                <span className="block text-sm text-muted">
                  {r.account ?? "No account"}
                  {r.reports > 0 && `, ${r.reports} ${r.reports === 1 ? "report" : "reports"} made`}
                </span>
              </td>
              <td className={cellClass}>{r.trainer_name ?? "Not provided"}</td>
              <td className={cellClass}>{dateRange(r.start_date, r.end_date) || "Not provided"}</td>
              <td className={cellClass}>{r.source_status ?? "Blank"}</td>
              <td className={cellClass}>{value(r.nominated)}</td>
              <td className={`${cellClass} text-sm`}>
                <span className="font-bold">Overall {value(r.overall)}</span>
                <span className="block text-muted">
                  Admin {value(r.admin)}, material {value(r.material)}, trainer {value(r.trainer)}
                </span>
              </td>
            </tr>
          ))}
        </ListTable>
      )}
      <Pager path="/training-feedback/smart" q={q} page={page} more={rows.length > PAGE} />
    </>
  );
}

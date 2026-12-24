import type { Metadata } from "next";
import Link from "next/link";
import { listParams, PAGE, Pager, SearchBox } from "@/components/pager";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Training Feedback" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function FeedbackPage({ searchParams }: Props) {
  const user = await requirePermission("training_feedback", "view");
  const { q, page, like, offset } = listParams(await searchParams);
  const rows = await withUser(
    user.id,
    (tx) => tx`
      select f.id, f.course_title, f.trainer_name, f.start_date::text, f.end_date::text,
             f.score_overall, f.prepared_by, f.created_at
      from training_feedback f
      where ${q} = '' or f.course_title ilike ${like} or f.trainer_name ilike ${like}
      order by f.created_at desc limit ${PAGE + 1} offset ${offset}`,
  );
  return (
    <>
      <PageHeader
        title="Training Feedback"
        description="Feedback reports on the Hexaware form, in Word and PDF."
      />
      <div className="mb-5 flex flex-wrap gap-2">
        <SearchBox q={q} label="Search reports" placeholder="Search by course or trainer" />
        <Link href="/training-feedback/forms" className={buttonVariants({ variant: "outline" })}>
          Forms responses
        </Link>
        {can(user, "training_feedback", "create") && (
          <>
            <Link href="/training-feedback/new" className={buttonVariants({ variant: "outline" })}>
              Type a report in
            </Link>
            <Link href="/training-feedback/smart" className={buttonVariants()}>
              Report from Metrics
            </Link>
          </>
        )}
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>
            {q ? "No report matches your search." : "No feedback reports yet."}
          </EmptyState>
        </Card>
      ) : (
        <ListTable
          caption="Feedback reports"
          head={["Course", "Trainer", "Dates", "Overall", "Prepared"]}
        >
          {rows.slice(0, PAGE).map((r) => (
            <tr key={r.id} className={rowClass}>
              <td className={cellClass}>
                <Link
                  href={`/training-feedback/${r.id}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {r.course_title}
                </Link>
              </td>
              <td className={cellClass}>{r.trainer_name ?? "Not provided"}</td>
              <td className={cellClass}>{dateRange(r.start_date, r.end_date) || "Not provided"}</td>
              <td className={cellClass}>{r.score_overall ? Number(r.score_overall) : "None"}</td>
              <td className={cellClass}>
                {formatDateTime(r.created_at)}
                <span className="block text-sm text-muted">{r.prepared_by}</span>
              </td>
            </tr>
          ))}
        </ListTable>
      )}
      <Pager path="/training-feedback" q={q} page={page} more={rows.length > PAGE} />
    </>
  );
}

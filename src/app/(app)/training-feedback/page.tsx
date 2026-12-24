import type { Metadata } from "next";
import Link from "next/link";
import { listParams, PAGE, Pager, SearchBox } from "@/components/pager";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { ratedTrainings } from "@/lib/ratings";

export const metadata: Metadata = { title: "Training Feedback" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function FeedbackPage({ searchParams }: Props) {
  const user = await requirePermission("training_feedback", "view");
  const { q, page, like, offset } = listParams(await searchParams);
  const rows = await withUser(user.id, (tx) =>
    ratedTrainings(tx, { like, limit: PAGE + 1, offset }),
  );
  const create = can(user, "training_feedback", "create");
  return (
    <>
      <PageHeader
        title="Training Feedback"
        description="Choose a training. Its ratings come from the CTaDel Metrics workbook."
      />
      <div className="mb-5 flex flex-wrap gap-2">
        <SearchBox
          q={q}
          label="Search trainings"
          placeholder="Search by course, trainer or account"
        />
        {create && (
          <Link href="/training-feedback/new" className={buttonVariants({ variant: "outline" })}>
            Training not listed
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>
            {q
              ? "No rated training matches your search."
              : "No training has ratings yet. Upload the CTaDel Metrics workbook in Master Data."}
          </EmptyState>
        </Card>
      ) : (
        <ListTable
          caption="Trainings with ratings"
          head={["Training", "Trainer", "Dates", "Overall rating"]}
        >
          {rows.slice(0, PAGE).map((r) => (
            <tr key={r.id} className={rowClass}>
              <td className={cellClass}>
                {create ? (
                  <Link
                    href={`/training-feedback/${r.id}`}
                    className="font-bold text-blue-600 hover:underline"
                  >
                    {r.course_title}
                  </Link>
                ) : (
                  <span className="font-bold">{r.course_title}</span>
                )}
                {r.account && <span className="block text-sm text-muted">{r.account}</span>}
              </td>
              <td className={cellClass}>{r.trainer_name ?? "Not provided"}</td>
              <td className={cellClass}>{dateRange(r.start_date, r.end_date) || "Not provided"}</td>
              <td className={cellClass}>{r.score_overall ?? "Not provided"}</td>
            </tr>
          ))}
        </ListTable>
      )}
      <Pager path="/training-feedback" q={q} page={page} more={rows.length > PAGE} />
    </>
  );
}

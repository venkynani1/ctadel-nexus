import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Downloads, type DocumentLink } from "@/components/downloads";
import { ReportFacts } from "@/components/report-facts";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/auth";
import { shortDate } from "@/lib/dates";
import { withUser } from "@/lib/db";
import type { FeedbackFields } from "@/lib/feedback";

export const metadata: Metadata = { title: "Feedback report" };

export default async function FeedbackReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("training_feedback", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { report: r, files } = await withUser(user.id, async (tx) => ({
    report: (
      await tx<
        (FeedbackFields & {
          comments: string[];
          prepared_by: string;
          prepared_on: string;
          entry_mode: string;
          batch_id: string | null;
        })[]
      >`
        select course_title, trainer_name, start_date::text, end_date::text, participants, score_admin::float,
               score_material::float, score_trainer::float, score_overall::float, comments, prepared_by,
               prepared_on::text, entry_mode, batch_id
        from training_feedback where id = ${id}`
    )[0],
    files: await tx<DocumentLink[]>`
      select id, file_name, created_at from documents
      where feedback_id = ${id} and archived_at is null order by file_name`,
  }));
  if (!r) notFound();
  const again =
    r.entry_mode === "manual"
      ? `/training-feedback/new?from=${id}`
      : `/training-feedback/${r.entry_mode === "forms" ? "forms" : "smart"}/${r.batch_id}`;
  return (
    <>
      <PageHeader
        title={r.course_title}
        description={`Prepared by ${r.prepared_by} on ${shortDate(r.prepared_on)}`}
      />
      <div className="max-w-3xl space-y-5">
        <Card>
          <CardTitle className="mb-3">Report</CardTitle>
          <Downloads
            files={files}
            allowed={can(user, "training_feedback", "export") || can(user, "documents", "export")}
          />
          {can(user, "training_feedback", "create") && (
            <p className="mt-4 text-muted">
              Something wrong?{" "}
              <Link href={again} className="text-blue-600 hover:underline">
                Make a corrected report
              </Link>
              . This one stays on file.
            </p>
          )}
        </Card>
        <Card>
          <CardTitle className="mb-4">Details on the form</CardTitle>
          <ReportFacts f={r} />
          <h3 className="mt-5 mb-1 font-bold text-navy-800">Comments</h3>
          {r.comments.length ? (
            <ul className="list-disc pl-5">
              {r.comments.map((c, i) => (
                <li key={i} className="break-words">
                  {c}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">None.</p>
          )}
        </Card>
      </div>
    </>
  );
}

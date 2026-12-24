import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CommentsField } from "@/components/comments-field";
import { ReportFacts } from "@/components/report-facts";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { aiStatus } from "@/lib/ai/config";
import { requirePermission } from "@/lib/auth";
import { shortDate, today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { missingFields, REQUIRED, type FeedbackFields } from "@/lib/feedback";
import { createSmart } from "../../actions";

export const metadata: Metadata = { title: "Report from Metrics" };

export default async function SmartReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("training_feedback", "create");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [ai, [batch]] = await Promise.all([
    aiStatus(),
    withUser(
      user.id,
      (tx) => tx<
        (FeedbackFields & {
          account: string | null;
          source_status: string | null;
          source_notes: string[];
        })[]
      >`
        select b.course_title, b.trainer_name, b.start_date::text, b.end_date::text, b.nominated as participants,
               b.feedback_admin::float as score_admin, b.feedback_material::float as score_material,
               b.feedback_trainer::float as score_trainer, b.overall_rating::float as score_overall,
               a.name as account, b.source_status, b.source_notes
        from training_batches b left join account_names a on a.id = b.account_id
        where b.id = ${id} and b.source = 'ctadel_metrics' and b.archived_at is null`,
    ),
  ]);
  if (!batch) notFound();
  const missing = missingFields(batch);
  return (
    <>
      <PageHeader
        title={batch.course_title}
        description={[batch.account, `Status in the sheet: ${batch.source_status ?? "blank"}`]
          .filter(Boolean)
          .join(" · ")}
      />
      <p className="mb-5">
        <Link href="/training-feedback/smart" className="text-blue-600 hover:underline">
          Choose another batch
        </Link>
      </p>
      <div className="max-w-3xl space-y-5">
        {(missing.length > 0 || batch.source_notes.length > 0) && (
          <div className="rounded-lg bg-warn-tint px-4 py-3 text-warn">
            {missing.length > 0 && (
              <p className="font-bold">
                Missing in the workbook: {missing.map((m) => REQUIRED[m]).join(", ")}.
              </p>
            )}
            {batch.source_notes.length > 0 && (
              <p>From the sheet: {batch.source_notes.join(". ")}.</p>
            )}
          </div>
        )}
        <Card>
          <CardTitle>From the Metrics workbook</CardTitle>
          <p className="mb-4 text-muted">
            To change a figure, correct the workbook and import it again.
          </p>
          <ReportFacts f={batch} />
        </Card>
        <Card>
          <ActionForm
            action={createSmart.bind(null, id)}
            submit="Generate Word and PDF"
            pendingLabel="Generating…"
          >
            <Field
              label="Prepared by"
              name="prepared_by"
              defaultValue={user.fullName}
              maxLength={120}
              required
              hint={`The report is dated ${shortDate(today())}.`}
            />
            <details>
              <summary className="cursor-pointer font-bold text-blue-600">
                Add participant comments (optional)
              </summary>
              <p className="my-2 text-muted">
                The workbook has no comments. Without them, that box on the form stays empty.
              </p>
              <CommentsField aiReady={ai.connected} />
            </details>
            {missing.length > 0 && (
              <>
                <input type="hidden" name="confirmed_missing" value={missing.join(",")} />
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="allow_missing" className="size-5 accent-blue-600" />
                  Generate anyway. The missing details stay blank on the form.
                </label>
              </>
            )}
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { CommentsField } from "@/components/comments-field";
import { ReportFacts } from "@/components/report-facts";
import { ResponseAnswers } from "@/components/response-answers";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { aiStatus } from "@/lib/ai/config";
import { can, requirePermission } from "@/lib/auth";
import { shortDate, today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { formsFacts } from "@/lib/forms-report";
import { missingFields, REQUIRED } from "@/lib/feedback";
import { formatDateTime } from "@/lib/utils";
import { createFromForms } from "../../actions";
import { setLeftOut, unlinkResponses } from "../actions";

export const metadata: Metadata = { title: "Report from Forms" };

export default async function FormsReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("training_feedback", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [ai, found, reports] = await Promise.all([
    aiStatus(),
    withUser(user.id, (tx) => formsFacts(tx, id)),
    withUser(
      user.id,
      (tx) => tx`select f.id, f.created_at, (select count(*)::int from feedback_responses r
                   where r.feedback_id = f.id) as responses
                 from training_feedback f where f.batch_id = ${id} and f.entry_mode = 'forms'
                 order by f.created_at desc`,
    ),
  ]);
  if (!found) notFound();
  const { fields, responses, counted, version } = found;
  const edit = can(user, "training_feedback", "edit");
  const create = edit && can(user, "training_feedback", "create");
  const missing = missingFields(fields);
  const comments = counted.flatMap((r) => r.answers.comments);
  return (
    <>
      <BackLink href="/training-feedback/forms">Forms responses</BackLink>
      <PageHeader
        title={fields.course_title}
        description={`${counted.length} of ${responses.length} ${responses.length === 1 ? "response" : "responses"} counted`}
      />
      <div className="max-w-3xl space-y-5">
        {missing.length > 0 && (
          <p className="rounded-lg bg-warn-tint px-4 py-3 font-bold text-warn">
            Missing: {missing.map((m) => REQUIRED[m]).join(", ")}.
          </p>
        )}
        <Card>
          <CardTitle>On the report</CardTitle>
          <p className="mb-4 text-muted">
            Scores are averages of the counted responses. The other details come from the workbook.
          </p>
          <ReportFacts f={fields} />
        </Card>
        {reports.length > 0 && (
          <Card>
            <CardTitle className="mb-3">Reports made</CardTitle>
            <ul className="space-y-1">
              {reports.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/training-feedback/${r.id}`}
                    className="text-blue-600 hover:underline"
                  >
                    {formatDateTime(r.created_at)}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {create && counted.length > 0 && (
          <Card>
            <ActionForm
              action={createFromForms.bind(null, id)}
              submit="Generate Word and PDF"
              pendingLabel="Generating…"
            >
              <input type="hidden" name="version" value={version} />
              <CommentsField
                key={version}
                aiReady={ai.connected}
                initial={comments.map((c) => c.replace(/\s*\n\s*/g, " ")).join("\n")}
              />
              <Field
                label="Prepared by"
                name="prepared_by"
                defaultValue={user.fullName}
                maxLength={120}
                required
                hint={`The report is dated ${shortDate(today())}.`}
              />
              {missing.length > 0 && (
                <>
                  <input type="hidden" name="confirmed_missing" value={missing.join(",")} />
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="allow_missing"
                      className="size-5 accent-blue-600"
                    />
                    Generate anyway. The missing details stay blank on the form.
                  </label>
                </>
              )}
            </ActionForm>
          </Card>
        )}
        <Card>
          <CardTitle className="mb-3">Responses</CardTitle>
          <ul>
            {responses.map((r) => (
              <li key={r.id} className="border-t border-line py-3">
                <p className="text-sm text-muted">
                  {[
                    r.submitted_at ? formatDateTime(r.submitted_at) : "No time",
                    r.feedback_id && "in a report",
                    r.left_out && "left out",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
                <div className={r.left_out ? "line-through opacity-70" : ""}>
                  <ResponseAnswers a={r.answers} />
                </div>
                {edit && (
                  <ActionForm
                    className="mt-2"
                    action={setLeftOut.bind(null, r.id, !r.left_out)}
                    submit={r.left_out ? "Count it again" : "Leave out"}
                    pendingLabel="Saving…"
                    variant="outline"
                  />
                )}
              </li>
            ))}
          </ul>
          {edit && responses.some((r) => !r.feedback_id) && (
            <div className="border-t border-line pt-4">
              <p className="mb-3 text-muted">
                Linked to the wrong training? Responses already in a report stay here.
              </p>
              <ActionForm
                action={unlinkResponses.bind(null, id)}
                submit="Unlink these responses"
                pendingLabel="Unlinking…"
                variant="danger"
              />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

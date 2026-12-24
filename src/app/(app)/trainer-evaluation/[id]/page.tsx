import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Downloads, type DocumentLink } from "@/components/downloads";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, Field, SelectField, TextAreaField } from "@/components/ui/form";
import { inputClass } from "@/components/ui/form-styles";
import { can, requirePermission } from "@/lib/auth";
import { shortDate } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { PARAMETERS } from "@/lib/documents/evaluation";
import { formatDateTime } from "@/lib/utils";
import { saveResult } from "../actions";

export const metadata: Metadata = { title: "Trainer evaluation" };

const MODES: Record<string, string> = {
  over_phone: "Over Phone",
  in_person: "In Person",
  questionnaire: "Questionnaire Used",
};
const RATINGS = [
  ["", "Not rated"],
  ["5", "5 Excellent"],
  ["4", "4 Good"],
  ["3", "3 Fair"],
  ["1", "1 Poor"],
  ["NA", "Not Applicable"],
];
const yesNo = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no");

export default async function EvaluationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("trainer_evaluation", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await withUser(user.id, async (tx) => ({
    e: (await tx`select *, evaluated_on::text as day from trainer_evaluations where id = ${id}`)[0],
    evaluators:
      await tx`select name, email from evaluation_evaluators where evaluation_id = ${id} order by position`,
    ratings:
      await tx`select parameter_no, rating, remarks from evaluation_ratings where evaluation_id = ${id}`,
    files: await tx<DocumentLink[]>`
      select id, file_name, created_at from documents
      where evaluation_id = ${id} and archived_at is null order by created_at desc, id`,
  }));
  if (!d.e) notFound();
  const e = d.e;
  const rated = (n: number) => d.ratings.find((r) => r.parameter_no === n);
  const canEdit = can(user, "trainer_evaluation", "edit");
  const allowed = can(user, "trainer_evaluation", "export") || can(user, "documents", "export");

  return (
    <>
      <PageHeader title={e.trainer_name} description={`${e.course_title} · ${e.vendor_name}`} />
      <div className="max-w-4xl space-y-5">
        <Card>
          <CardTitle className="mb-1">Form</CardTitle>
          <p className="mb-4 text-muted">
            {shortDate(e.day)}, {MODES[e.mode]}
            {e.mode_details && ` (${e.mode_details})`}. Evaluators:{" "}
            {d.evaluators.map((p) => p.name).join(", ")}.
          </p>
          <Downloads files={d.files.slice(0, 1)} allowed={allowed} />
          {d.files.length > 1 && allowed && (
            <details className="mt-3">
              <summary className="cursor-pointer font-bold text-blue-600">Earlier copies</summary>
              <ul className="mt-2 list-disc pl-5">
                {d.files.slice(1).map((f) => (
                  <li key={f.id}>
                    <a href={`/documents/${f.id}`} className="text-blue-600 hover:underline">
                      {formatDateTime(f.created_at)}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
        <Card>
          <CardTitle>Result</CardTitle>
          <p className="mb-4 text-muted">
            {canEdit
              ? "Optional. Enter what the evaluators decided, so it counts when you compare vendors."
              : "What the evaluators decided."}
          </p>
          <ActionForm
            action={saveResult.bind(null, id)}
            submit="Save result"
            pendingLabel="Saving…"
            readOnly={!canEdit}
          >
            <div className="space-y-3">
              {PARAMETERS.map((name, i) => (
                <div key={name} className="grid items-center gap-2 sm:grid-cols-[1fr_10rem_1.4fr]">
                  <span className="font-bold text-navy-800">{name}</span>
                  <select
                    name={`rating_${i + 1}`}
                    aria-label={`Rating, ${name}`}
                    defaultValue={rated(i + 1)?.rating ?? ""}
                    className={inputClass}
                  >
                    {RATINGS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    name={`remarks_${i + 1}`}
                    aria-label={`Remarks, ${name}`}
                    placeholder="Remarks"
                    maxLength={200}
                    defaultValue={rated(i + 1)?.remarks ?? ""}
                    className={inputClass}
                  />
                </div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <YesNo
                label="Delivered overseas training"
                name="delivered_overseas"
                value={yesNo(e.delivered_overseas)}
              />
              <YesNo
                label="Available at the required dates"
                name="available_on_dates"
                value={yesNo(e.available_on_dates)}
              />
            </div>
            <TextAreaField
              label="Overall feedback on trainer"
              name="trainer_remarks"
              maxLength={600}
              defaultValue={e.trainer_remarks ?? ""}
            />
            <TextAreaField
              label="Overall feedback on vendor"
              name="vendor_remarks"
              maxLength={600}
              defaultValue={e.vendor_remarks ?? ""}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Decision" name="decision" defaultValue={e.decision ?? ""}>
                <option value="">Not decided</option>
                <option value="approve">Approve</option>
                <option value="reject">Reject</option>
                <option value="hold">Hold and re-evaluate</option>
              </SelectField>
              <Field
                label="Reason"
                name="decision_reason"
                maxLength={200}
                defaultValue={e.decision_reason ?? ""}
              />
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

function YesNo({ label, name, value }: { label: string; name: string; value: string }) {
  return (
    <SelectField label={label} name={name} defaultValue={value}>
      <option value="">Not recorded</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </SelectField>
  );
}

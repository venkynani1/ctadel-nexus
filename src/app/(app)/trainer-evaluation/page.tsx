import type { Metadata } from "next";
import { DownloadForm } from "@/components/download-form";
import { EvaluationMode } from "@/components/evaluation-mode";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { Field, SelectField, TextAreaField } from "@/components/ui/form";
import { inputClass } from "@/components/ui/form-styles";
import { can, requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { PARAMETERS } from "@/lib/evaluation";

export const metadata: Metadata = { title: "Trainer Evaluation" };

const RATINGS = [
  ["", "Not rated"],
  ["5", "5 Excellent"],
  ["4", "4 Good"],
  ["3", "3 Fair"],
  ["1", "1 Poor"],
  ["NA", "Not Applicable"],
];

export default async function EvaluationPage() {
  const user = await requirePermission("trainer_evaluation", "view");
  return (
    <>
      <PageHeader
        title="Trainer Evaluation"
        description="Fill in the details and download the Hexaware evaluation form in Word."
      />
      {can(user, "trainer_evaluation", "create") ? (
        <DownloadForm
          url="/trainer-evaluation/file"
          files={[{ format: "docx", label: "Download Word form" }]}
          className="max-w-4xl space-y-5"
        >
          <Card className="space-y-4">
            <Field label="Course name" name="course" maxLength={300} required />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Vendor name" name="vendor" maxLength={200} required />
              <Field label="Trainer name" name="trainer" maxLength={200} required />
              <Field
                label="Evaluation date"
                name="evaluatedOn"
                type="date"
                defaultValue={today()}
                required
              />
              <EvaluationMode />
            </div>
            {[1, 2, 3].map((n) => (
              <div key={n} className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={`Evaluator ${n} name${n > 1 ? " (optional)" : ""}`}
                  name={`evaluator_${n}_name`}
                  maxLength={120}
                  required={n === 1}
                />
                <Field
                  label={`Evaluator ${n} email${n > 1 ? " (optional)" : ""}`}
                  name={`evaluator_${n}_email`}
                  type="email"
                  required={n === 1}
                />
              </div>
            ))}
          </Card>
          <Card>
            <details>
              <summary className="cursor-pointer font-bold text-blue-600">
                Add ratings and the decision (optional)
              </summary>
              <div className="mt-4 space-y-4">
                <CardTitle>Ratings</CardTitle>
                {PARAMETERS.map((name, i) => (
                  <div
                    key={name}
                    className="grid items-center gap-2 sm:grid-cols-[1fr_10rem_1.4fr]"
                  >
                    <span className="font-bold text-navy-800">{name}</span>
                    <select
                      name={`rating_${i + 1}`}
                      aria-label={`Rating, ${name}`}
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
                      className={inputClass}
                    />
                  </div>
                ))}
                <div className="grid gap-4 sm:grid-cols-2">
                  <YesNo label="Delivered overseas training" name="overseas" />
                  <YesNo label="Available at the required dates" name="available" />
                </div>
                <TextAreaField
                  label="Overall feedback on trainer"
                  name="trainerRemarks"
                  maxLength={600}
                />
                <TextAreaField
                  label="Overall feedback on vendor"
                  name="vendorRemarks"
                  maxLength={600}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField label="Decision" name="decision">
                    <option value="">Not decided</option>
                    <option value="approve">Approve</option>
                    <option value="reject">Reject</option>
                    <option value="hold">Hold and re-evaluate</option>
                  </SelectField>
                  <Field label="Reason" name="reason" maxLength={200} />
                </div>
              </div>
            </details>
          </Card>
        </DownloadForm>
      ) : (
        <p>You do not have permission to make evaluation forms.</p>
      )}
    </>
  );
}

function YesNo({ label, name }: { label: string; name: string }) {
  return (
    <SelectField label={label} name={name}>
      <option value="">Not recorded</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </SelectField>
  );
}

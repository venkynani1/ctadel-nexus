import type { Metadata } from "next";
import { EvaluationMode } from "@/components/evaluation-mode";
import { Card, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { createEvaluation } from "../actions";

export const metadata: Metadata = { title: "New trainer evaluation" };

export default async function NewEvaluationPage() {
  const user = await requirePermission("trainer_evaluation", "create");
  const { vendors, trainers } = can(user, "vendors", "view")
    ? await withUser(user.id, async (tx) => ({
        vendors: await tx`select name from vendors where archived_at is null order by lower(name)`,
        trainers:
          await tx`select distinct full_name as name from trainers where archived_at is null order by 1`,
      }))
    : { vendors: [], trainers: [] };
  return (
    <>
      <PageHeader
        title="New trainer evaluation"
        description="Fills the form's details. Evaluators add ratings and remarks later."
      />
      <Card className="max-w-3xl">
        <ActionForm
          action={createEvaluation}
          submit="Generate Word form"
          pendingLabel="Generating…"
        >
          <Field label="Course name" name="course_title" maxLength={300} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Vendor name" name="vendor_name" list="vendors" maxLength={200} required />
            <Field
              label="Trainer name"
              name="trainer_name"
              list="trainers"
              maxLength={200}
              required
            />
            <Field
              label="Evaluation date"
              name="evaluated_on"
              type="date"
              defaultValue={today()}
              required
            />
          </div>
          <datalist id="vendors">
            {vendors.map((v) => (
              <option key={v.name} value={v.name} />
            ))}
          </datalist>
          <datalist id="trainers">
            {trainers.map((t) => (
              <option key={t.name} value={t.name} />
            ))}
          </datalist>
          <EvaluationMode />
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
        </ActionForm>
      </Card>
    </>
  );
}

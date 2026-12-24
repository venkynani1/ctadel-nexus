import type { Metadata } from "next";
import { CommentsField } from "@/components/comments-field";
import { Card, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { aiStatus } from "@/lib/ai/config";
import { requirePermission } from "@/lib/auth";
import { shortDate, today } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { createManual } from "../actions";

export const metadata: Metadata = { title: "New feedback report" };
type Props = { searchParams: Promise<{ from?: string | string[] }> };

export default async function NewFeedbackPage({ searchParams }: Props) {
  const user = await requirePermission("training_feedback", "create");
  const { from } = await searchParams;
  const ai = await aiStatus();
  // Starting from an earlier report is how a mistake is corrected: the earlier one stays on file.
  const [old] =
    typeof from === "string" && /^[0-9a-f-]{36}$/i.test(from)
      ? await withUser(
          user.id,
          (
            tx,
          ) => tx`select course_title, trainer_name, start_date::text, end_date::text, participants,
                            score_admin::float, score_material::float, score_trainer::float,
                            score_overall::float, comments, prepared_by
                     from training_feedback where id = ${from} and entry_mode = 'manual'`,
        )
      : [];
  const number = (label: string, name: string, hint?: string) => (
    <Field
      label={label}
      name={name}
      inputMode="decimal"
      defaultValue={old?.[name] ?? ""}
      hint={hint}
    />
  );
  return (
    <>
      <PageHeader
        title="New feedback report"
        description={`Dated ${shortDate(today())}. Scores are out of 5.`}
      />
      <Card className="max-w-3xl">
        <ActionForm action={createManual} submit="Generate Word and PDF" pendingLabel="Generating…">
          <Field
            label="Course title"
            name="course_title"
            defaultValue={old?.course_title}
            maxLength={300}
            required
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Trainer name"
              name="trainer_name"
              defaultValue={old?.trainer_name ?? ""}
              maxLength={200}
            />
            <Field
              label="Number of participants"
              name="participants"
              inputMode="numeric"
              defaultValue={old?.participants ?? ""}
            />
            <Field
              label="Course start date"
              name="start_date"
              type="date"
              defaultValue={old?.start_date ?? ""}
            />
            <Field
              label="Course end date"
              name="end_date"
              type="date"
              defaultValue={old?.end_date ?? ""}
            />
            {number("Training Administration", "score_admin")}
            {number("Training Design and Methodology", "score_material")}
            {number("Trainer Delivery", "score_trainer")}
            {number(
              "Overall rating",
              "score_overall",
              "Leave blank to use the average of the three scores.",
            )}
          </div>
          <CommentsField aiReady={ai.connected} initial={old?.comments.join("\n")} />
          <Field
            label="Prepared by"
            name="prepared_by"
            defaultValue={old?.prepared_by ?? user.fullName}
            maxLength={120}
            required
          />
          <label className="flex items-center gap-2">
            <input type="checkbox" name="allow_missing" className="size-5 accent-blue-600" />
            Generate even if some details are missing. They stay blank on the form.
          </label>
        </ActionForm>
      </Card>
    </>
  );
}

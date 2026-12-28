import type { PageProps } from "@/client/page";
import { BackLink } from "@/components/back-link";
import { FeedbackDownload } from "@/components/feedback-download";
import { Card, PageHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/form";

export const title = "Feedback report";

export default function TypedFeedbackPage({
  data: { ai },
  user,
}: PageProps<{ ai: { connected: boolean } }>) {
  const score = (label: string, name: string, hint?: string) => (
    <Field label={label} name={name} inputMode="decimal" hint={hint} />
  );
  return (
    <>
      <BackLink href="/training-feedback">Training Feedback</BackLink>
      <PageHeader
        title="Feedback report"
        description="For a training that is not in the workbook. Scores are out of 5."
      />
      <Card className="max-w-3xl">
        <FeedbackDownload aiReady={ai.connected} preparedBy={user.fullName}>
          <Field label="Course title" name="course_title" maxLength={300} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Trainer name" name="trainer_name" maxLength={200} />
            <Field label="Number of participants" name="participants" inputMode="numeric" />
            <Field label="Course start date" name="start_date" type="date" />
            <Field label="Course end date" name="end_date" type="date" />
            {score("Training Administration", "score_admin")}
            {score("Training Design and Methodology", "score_material")}
            {score("Trainer Delivery", "score_trainer")}
            {score("Overall rating", "score_overall", "Blank uses the average of the three.")}
          </div>
        </FeedbackDownload>
      </Card>
    </>
  );
}

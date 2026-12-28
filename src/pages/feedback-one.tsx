import { Missing } from "@/components/missing";
import type { ImportedComment, TypedComments } from "@/lib/feedback";
import type { Batch } from "@/components/upload-comments";
import type { PageProps } from "@/client/page";
import { BackLink } from "@/components/back-link";
import { FeedbackDownload } from "@/components/feedback-download";
import { ReportFacts } from "@/components/report-facts";
import { Card, PageHeader } from "@/components/ui/card";

export const title = "Feedback report";

type Data = {
  ai: { connected: boolean };
  training: Batch | null;
  typed: TypedComments | null;
  imported: ImportedComment[];
};

export default function FeedbackReportPage({
  data: { ai, training, typed, imported },
  user,
}: PageProps<Data>) {
  if (!training) return <Missing />;
  return (
    <>
      <BackLink href="/training-feedback">Training Feedback</BackLink>
      <PageHeader title={training.course_title} description={training.account ?? undefined} />
      <div className="max-w-3xl space-y-5">
        <Card>
          <ReportFacts f={training} />
        </Card>
        <Card>
          <FeedbackDownload
            aiReady={ai.connected}
            preparedBy={user.fullName}
            batch={training}
            typed={typed}
            imported={imported}
          >
            <input type="hidden" name="training" value={training.id} />
          </FeedbackDownload>
        </Card>
      </div>
    </>
  );
}

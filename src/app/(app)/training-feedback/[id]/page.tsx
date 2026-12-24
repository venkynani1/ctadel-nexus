import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { FeedbackDownload } from "@/components/feedback-download";
import { ReportFacts } from "@/components/report-facts";
import { Card, PageHeader } from "@/components/ui/card";
import { aiStatus } from "@/lib/ai/config";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { commentsFromRatings } from "@/lib/feedback";
import { ratedTrainings } from "@/lib/ratings";

export const metadata: Metadata = { title: "Feedback report" };

export default async function FeedbackReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("training_feedback", "create");
  const { id } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const [ai, [training]] = await Promise.all([
    aiStatus(),
    withUser(user.id, (tx) => ratedTrainings(tx, { id })),
  ]);
  if (!training) notFound();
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
            comments={commentsFromRatings(training).join("\n")}
          >
            <input type="hidden" name="training" value={training.id} />
          </FeedbackDownload>
        </Card>
      </div>
    </>
  );
}

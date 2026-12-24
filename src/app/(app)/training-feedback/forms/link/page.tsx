import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { ResponseAnswers } from "@/components/response-answers";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/form";
import { inputClass } from "@/components/ui/form-styles";
import { requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";
import type { Answers } from "@/lib/microsoft/forms";
import { formatDateTime } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { linkResponses } from "../actions";

export const metadata: Metadata = { title: "Link responses" };
type Props = { searchParams: Promise<{ training?: string | string[]; q?: string | string[] }> };

export default async function LinkPage({ searchParams }: Props) {
  const user = await requirePermission("training_feedback", "edit");
  const params = await searchParams;
  const training = typeof params.training === "string" ? params.training.slice(0, 301) : "";
  const q = (typeof params.q === "string" ? params.q : training).trim().slice(0, 300);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const { responses, batches } = await withUser(user.id, async (tx) => ({
    responses: await tx<{ id: string; answers: Answers; submitted_at: Date | null }[]>`
      select id, answers, submitted_at from feedback_responses
      where batch_id is null and lower(coalesce(training_name, '')) = lower(${training})
      order by submitted_at desc nulls last limit 1000`,
    batches: q
      ? await tx`
          select b.id, b.course_title, b.trainer_name, b.start_date::text, b.end_date::text, b.source,
                 a.name as account, lower(b.course_title) = lower(${training}) as same,
                 exists (select 1 from feedback_responses r where r.batch_id = b.id
                         and lower(r.training_name) = lower(${training})) as before
          from training_batches b left join account_names a on a.id = b.account_id
          where b.archived_at is null
            and (b.course_title ilike ${like} or b.trainer_name ilike ${like} or a.name ilike ${like})
          order by lower(b.course_title) = lower(${training}) desc, b.start_date desc nulls last limit 50`
      : [],
  }));
  if (!responses.length) redirect("/training-feedback/forms");
  const same = batches.filter((b) => b.same);
  return (
    <>
      <BackLink href="/training-feedback/forms">Forms responses</BackLink>
      <PageHeader
        title={training || "Training name left blank"}
        description={`${responses.length} ${responses.length === 1 ? "response" : "responses"} not linked to a training yet.`}
      />
      <form className="mb-5 flex max-w-3xl flex-wrap gap-2">
        <input type="hidden" name="training" value={training} />
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search trainings</span>
          <input
            name="q"
            defaultValue={q}
            placeholder="Search by course, trainer or account"
            className={inputClass}
          />
        </label>
        <button className={buttonVariants({ variant: "outline" })}>Search trainings</button>
      </form>
      <div className="max-w-3xl">
        <ActionForm action={linkResponses} submit="Link to this training" pendingLabel="Linking…">
          <Card>
            <CardTitle className="mb-1">Which training is this?</CardTitle>
            <p className="mb-4 text-muted">
              Choose the exact batch by its dates. Batches are never combined.
            </p>
            {batches.length === 0 ? (
              <EmptyState>No training matches. Search with another word.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {batches.map((b) => (
                  <li key={b.id}>
                    <label className="flex gap-3">
                      <input
                        type="radio"
                        name="batch"
                        value={b.id}
                        required
                        defaultChecked={same.length === 1 && b.same}
                        className="mt-1 size-5 shrink-0 accent-blue-600"
                      />
                      <span className="min-w-0">
                        <span className="font-bold break-words">{b.course_title}</span>{" "}
                        {b.same && <Badge tone="good">Same title</Badge>}{" "}
                        {b.before && <Badge>Linked before</Badge>}
                        <span className="block text-sm text-muted">
                          {[
                            dateRange(b.start_date, b.end_date) || "No dates",
                            b.trainer_name,
                            b.account,
                            WORKBOOK_NAMES[b.source as WorkbookKind],
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardTitle className="mb-1">Responses to link</CardTitle>
            <p className="mb-4 text-muted">
              Untick any that belong to another batch. You can link those afterwards.
            </p>
            <ul className="space-y-3">
              {responses.map((r) => (
                <li key={r.id}>
                  <label className="flex gap-3">
                    <input
                      type="checkbox"
                      name="response"
                      value={r.id}
                      defaultChecked
                      className="mt-1 size-5 shrink-0 accent-blue-600"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm text-muted">
                        {r.submitted_at ? formatDateTime(r.submitted_at) : "No time"}
                      </span>
                      <ResponseAnswers a={r.answers} />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Card>
        </ActionForm>
      </div>
    </>
  );
}

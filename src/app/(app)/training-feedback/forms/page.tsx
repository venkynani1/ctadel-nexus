import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/back-link";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Forms responses" };
const linkClass = "font-bold text-blue-600 hover:underline";

export default async function ResponsesPage() {
  const user = await requirePermission("training_feedback", "view");
  const edit = can(user, "training_feedback", "edit");
  const { open, linked } = await withUser(user.id, async (tx) => ({
    open: await tx`
      select min(training_name) as name, count(*)::int as responses, max(submitted_at) as latest
      from feedback_responses where batch_id is null group by lower(training_name)
      order by max(submitted_at) desc nulls last limit 200`,
    linked: await tx`
      select b.id, b.course_title, b.start_date::text, b.end_date::text, count(*)::int as responses,
             count(*) filter (where r.feedback_id is null and not r.left_out)::int as fresh,
             max(r.submitted_at) as latest
      from feedback_responses r join training_batches b on b.id = r.batch_id
      group by b.id order by max(r.submitted_at) desc nulls last limit 200`,
  }));
  return (
    <>
      <BackLink href="/training-feedback">Training Feedback</BackLink>
      <PageHeader
        title="Forms responses"
        description="Link responses to the training they are about, check them, then make the report."
      />
      <div className="space-y-6">
        <section>
          <CardTitle className="mb-3">Not linked to a training yet</CardTitle>
          {open.length === 0 ? (
            <Card>
              <EmptyState>
                {linked.length
                  ? "Every response is linked."
                  : "No responses yet. They arrive with each synchronization once a form is connected."}
              </EmptyState>
            </Card>
          ) : (
            <ListTable
              caption="Responses without a training"
              head={["Training, as answered on the form", "Responses", "Latest"]}
            >
              {open.map((g) => (
                <tr key={g.name ?? ""} className={rowClass}>
                  <td className={cellClass}>
                    {edit ? (
                      <Link
                        href={`/training-feedback/forms/link?${new URLSearchParams({ training: g.name ?? "" })}`}
                        className={linkClass}
                      >
                        {g.name ?? "Left blank"}
                      </Link>
                    ) : (
                      (g.name ?? "Left blank")
                    )}
                  </td>
                  <td className={cellClass}>{g.responses}</td>
                  <td className={cellClass}>{g.latest ? formatDateTime(g.latest) : ""}</td>
                </tr>
              ))}
            </ListTable>
          )}
        </section>
        {linked.length > 0 && (
          <section>
            <CardTitle className="mb-3">Linked</CardTitle>
            <ListTable
              caption="Trainings with responses"
              head={["Training", "Dates", "Responses", "Latest"]}
            >
              {linked.map((b) => (
                <tr key={b.id} className={rowClass}>
                  <td className={cellClass}>
                    <Link href={`/training-feedback/forms/${b.id}`} className={linkClass}>
                      {b.course_title}
                    </Link>
                  </td>
                  <td className={cellClass}>
                    {dateRange(b.start_date, b.end_date) || "Not provided"}
                  </td>
                  <td className={cellClass}>
                    {b.responses}
                    <span className="block text-sm text-muted">
                      {b.fresh ? `${b.fresh} not in a report yet` : "All in a report"}
                    </span>
                  </td>
                  <td className={cellClass}>{b.latest ? formatDateTime(b.latest) : ""}</td>
                </tr>
              ))}
            </ListTable>
          </section>
        )}
      </div>
    </>
  );
}

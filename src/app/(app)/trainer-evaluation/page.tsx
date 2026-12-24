import type { Metadata } from "next";
import Link from "next/link";
import { listParams, PAGE, Pager, SearchBox } from "@/components/pager";
import { buttonVariants } from "@/components/ui/button";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission } from "@/lib/auth";
import { shortDate } from "@/lib/dates";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "Trainer Evaluation" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const DECISION = {
  approve: ["Approved", "good"],
  reject: ["Rejected", "bad"],
  hold: ["On hold", "warn"],
} as const;

export default async function EvaluationsPage({ searchParams }: Props) {
  const user = await requirePermission("trainer_evaluation", "view");
  const { q, page, like, offset } = listParams(await searchParams);
  const rows = await withUser(
    user.id,
    (tx) => tx`
      select id, course_title, trainer_name, vendor_name, evaluated_on::text as day, decision
      from trainer_evaluations
      where ${q} = '' or course_title ilike ${like} or trainer_name ilike ${like} or vendor_name ilike ${like}
      order by evaluated_on desc, created_at desc limit ${PAGE + 1} offset ${offset}`,
  );
  return (
    <>
      <PageHeader
        title="Trainer Evaluation"
        description="The Hexaware External Trainer Evaluation Form, ready to edit in Word."
      />
      <div className="mb-5 flex flex-wrap gap-2">
        <SearchBox
          q={q}
          label="Search evaluations"
          placeholder="Search by course, trainer or vendor"
        />
        {can(user, "trainer_evaluation", "create") && (
          <Link href="/trainer-evaluation/new" className={buttonVariants()}>
            New evaluation
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>
            {q ? "No evaluation matches your search." : "No evaluations yet."}
          </EmptyState>
        </Card>
      ) : (
        <ListTable
          caption="Trainer evaluations"
          head={["Trainer", "Course", "Vendor", "Date", "Decision"]}
        >
          {rows.slice(0, PAGE).map((r) => {
            const decision = r.decision && DECISION[r.decision as keyof typeof DECISION];
            return (
              <tr key={r.id} className={rowClass}>
                <td className={cellClass}>
                  <Link
                    href={`/trainer-evaluation/${r.id}`}
                    className="font-bold text-blue-600 hover:underline"
                  >
                    {r.trainer_name}
                  </Link>
                </td>
                <td className={cellClass}>{r.course_title}</td>
                <td className={cellClass}>{r.vendor_name}</td>
                <td className={cellClass}>{shortDate(r.day)}</td>
                <td className={cellClass}>
                  {decision ? <Badge tone={decision[1]}>{decision[0]}</Badge> : <Badge>Open</Badge>}
                </td>
              </tr>
            );
          })}
        </ListTable>
      )}
      <Pager path="/trainer-evaluation" q={q} page={page} more={rows.length > PAGE} />
    </>
  );
}

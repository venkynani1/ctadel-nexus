import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/back-link";
import { listParams, PAGE, Pager, SearchBox } from "@/components/pager";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { attendanceSummaries } from "@/lib/attendance";
import { can, requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "Attendance" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function AttendancePage({ searchParams }: Props) {
  const user = await requirePermission("attendance", "view");
  const { q, page, like, offset } = listParams(await searchParams);
  const rows = await withUser(user.id, (tx) =>
    attendanceSummaries(tx, { like, limit: PAGE + 1, offset }),
  );
  return (
    <>
      {can(user, "master_data", "view") && (
        <BackLink href="/master-data">Master Data Management</BackLink>
      )}
      <PageHeader
        title="Attendance"
        description="Session attendance from the active CTaDel Metrics workbook."
      />
      <div className="mb-5">
        <SearchBox q={q} label="Search attendance" placeholder="Search by training or account" />
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>
            {q
              ? "No attendance list matches your search."
              : "No attendance yet. It arrives with the CTaDel Metrics workbook."}
          </EmptyState>
        </Card>
      ) : (
        <ListTable
          caption="Attendance lists"
          head={["Training", "Sessions", "People", "Met the minimum", "Present"]}
        >
          {rows.slice(0, PAGE).map((r) => (
            <tr key={r.id} className={rowClass}>
              <td className={cellClass}>
                <Link
                  href={`/master-data/attendance/${r.id}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {r.title}
                </Link>
                {r.account && <span className="block text-sm text-muted">{r.account}</span>}
                {!r.batch_id && <Badge tone="warn">No matching training</Badge>}
              </td>
              <td className={cellClass}>
                {r.sessions}
                <span className="block text-sm whitespace-nowrap text-muted">
                  {dateRange(r.first, r.last)}
                </span>
              </td>
              <td className={cellClass}>{r.people}</td>
              <td className={cellClass}>{r.met}</td>
              <td className={cellClass}>{r.present === null ? "Not marked" : `${r.present}%`}</td>
            </tr>
          ))}
        </ListTable>
      )}
      <Pager path="/master-data/attendance" q={q} page={page} more={rows.length > PAGE} />
    </>
  );
}

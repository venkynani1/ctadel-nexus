import type { PageProps } from "@/client/page";
import { Link } from "@/client/router";
import { BackLink } from "@/components/back-link";
import { Pager, SearchBox } from "@/components/pager";
import { listParams, PAGE } from "@/lib/paging";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can } from "@/lib/modules";
import { dateRange } from "@/lib/dates";

export const title = "Attendance";

export type AttendanceSummary = {
  id: string;
  title: string;
  first: string;
  last: string;
  batch_id: string | null;
  account: string | null;
  nominated: number | null;
  attended: number | null;
  people: number;
  met: number;
  sessions: number;
  /** Share of all session marks that say Present, in percent. */
  present: number | null;
};

export default function AttendancePage({
  data: { rows },
  user,
  search,
}: PageProps<{ rows: AttendanceSummary[] }>) {
  const { q, page } = listParams(search);
  return (
    <>
      {can(user, "master_data", "view") && <BackLink href="/master-data">Master Data</BackLink>}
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

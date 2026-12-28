import { Missing } from "@/components/missing";
import type { AttendanceSummary } from "./attendance";
import type { PageProps } from "@/client/page";
import { BackLink } from "@/components/back-link";
import { PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { dateRange, shortDate } from "@/lib/dates";

export const title = "Attendance";

type Data = {
  list: AttendanceSummary | null;
  sessions: { id: string; day: string }[];
  people: {
    id: string;
    employee_id: string | null;
    employee_name: string | null;
    source_status: string | null;
    marks: Record<string, string>;
  }[];
};

export default function AttendanceListPage({ data: { list, sessions, people } }: PageProps<Data>) {
  if (!list) return <Missing />;
  const differs = [
    list.nominated !== null && list.nominated !== list.people
      ? `${list.nominated} nominated, but this list has ${list.people} people`
      : null,
    list.attended !== null && list.attended !== list.met
      ? `${list.attended} attended, but this list has ${list.met} who met the minimum`
      : null,
  ].filter(Boolean);

  return (
    <>
      <BackLink href="/master-data/attendance">Attendance</BackLink>
      <PageHeader
        title={list.title}
        description={[list.account, dateRange(list.first, list.last)].filter(Boolean).join(", ")}
      />
      <p className="mb-5">
        {list.people} people, {list.met} met the minimum number of sessions
        {list.present !== null && `, ${list.present}% present across ${list.sessions} sessions`}.
      </p>
      {!list.batch_id && (
        <p className="mb-5 rounded-lg bg-warn-tint px-4 py-3 text-warn">
          No single training on the Training Template sheet has this name and overlapping dates. Use
          the same course title on both sheets, then upload the workbook again.
        </p>
      )}
      {differs.length > 0 && (
        <p className="mb-5 rounded-lg bg-warn-tint px-4 py-3 text-warn">
          The Training Template sheet says {differs.join(", and ")}.
        </p>
      )}
      <ListTable
        caption="Attendance by person"
        head={[
          "Employee ID",
          "Name",
          ...sessions.map((s) => shortDate(s.day).slice(0, -5)),
          "Status",
        ]}
      >
        {people.map((p) => (
          <tr key={p.id} className={rowClass}>
            <td className={cellClass}>{p.employee_id}</td>
            <td className={cellClass}>{p.employee_name}</td>
            {sessions.map((s) => (
              <td key={s.id} className={cellClass}>
                {p.marks[s.id]}
              </td>
            ))}
            <td className={cellClass}>{p.source_status}</td>
          </tr>
        ))}
      </ListTable>
    </>
  );
}

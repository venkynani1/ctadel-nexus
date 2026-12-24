import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { attendanceSummaries } from "@/lib/attendance";
import { requirePermission } from "@/lib/auth";
import { dateRange, shortDate } from "@/lib/dates";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "Attendance" };

export default async function AttendanceListPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("attendance", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { list, sessions, people } = await withUser(user.id, async (tx) => ({
    list: (await attendanceSummaries(tx, { id }))[0],
    sessions: await tx`select id, session_date::text as day from training_sessions
                       where sheet_id = ${id} order by position`,
    people: await tx`
      select p.id, p.employee_id, p.employee_name, p.source_status,
             coalesce(json_object_agg(r.session_id, r.source_value)
                      filter (where r.session_id is not null), '{}') as marks
      from attendance_people p left join attendance_records r on r.person_id = p.id
      where p.sheet_id = ${id} group by p.id order by p.position`,
  }));
  if (!list) notFound();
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

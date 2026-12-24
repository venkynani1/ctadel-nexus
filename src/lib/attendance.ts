import "server-only";
import { randomUUID } from "node:crypto";
import { isPresent, type AttendanceBlock } from "./attendance-sheet";
import type { Tx } from "./db";

/** What the import preview says about attendance. */
export async function attendanceNote(tx: Tx, blocks: AttendanceBlock[]) {
  if (!blocks.length) return "This file has no attendance lists, so the current ones stay.";
  const known = await tx`
    select 1 from attendance_sheets where content_hash = any(${blocks.map((b) => b.hash)})`;
  const fresh = blocks.length - known.length;
  return `${blocks.length} attendance lists, ${fresh || "none"} new or changed.`;
}

/**
 * Makes the lists of this file the current ones. A list that was imported before is used again, so
 * restoring an earlier workbook also restores its attendance.
 */
export async function saveAttendance(tx: Tx, versionId: string, blocks: AttendanceBlock[]) {
  if (!blocks.length) return;
  const known = new Map(
    (
      await tx`select id, content_hash from attendance_sheets
               where content_hash = any(${blocks.map((b) => b.hash)})`
    ).map((r) => [r.content_hash as string, r.id as string]),
  );
  await tx`update attendance_sheets set is_current = false where is_current`;

  const sheets: { id: string; block: AttendanceBlock }[] = [];
  for (const block of blocks) {
    const id = known.get(block.hash);
    if (id)
      await tx`update attendance_sheets set is_current = true, source_row = ${block.row} where id = ${id}`;
    else sheets.push({ id: randomUUID(), block });
  }
  if (sheets.length) {
    await tx`insert into attendance_sheets ${tx(
      sheets.map(({ id, block }) => {
        const dates = [...block.dates].sort();
        return {
          id,
          version_id: versionId,
          title: block.title,
          source_row: block.row,
          first_date: dates[0],
          last_date: dates[dates.length - 1],
          content_hash: block.hash,
        };
      }),
    )}`;
    const sessions = sheets.flatMap(({ id, block }) =>
      block.dates.map((date, i) => ({ id: randomUUID(), sheet: id, i, date })),
    );
    const people = sheets.flatMap(({ id, block }) =>
      block.people.map((p, i) => ({ ...p, uuid: randomUUID(), sheet: id, i })),
    );
    const bySheet = Map.groupBy(sessions, (s) => s.sheet);
    const marks = people.flatMap((p) =>
      p.marks.flatMap((mark, i) =>
        mark ? [{ session: bySheet.get(p.sheet)![i].id, person: p.uuid, mark }] : [],
      ),
    );
    // One statement for each table: thousands of marks would be slow one by one.
    await tx`insert into training_sessions (id, sheet_id, position, session_date)
      select * from unnest(${sessions.map((s) => s.id)}::uuid[], ${sessions.map((s) => s.sheet)}::uuid[],
        ${sessions.map((s) => s.i)}::int[], ${sessions.map((s) => s.date)}::date[])`;
    await tx`insert into attendance_people
        (id, sheet_id, position, employee_id, employee_name, source_status, met_minimum)
      select * from unnest(${people.map((p) => p.uuid)}::uuid[], ${people.map((p) => p.sheet)}::uuid[],
        ${people.map((p) => p.i)}::int[], ${people.map((p) => p.id)}::text[],
        ${people.map((p) => p.name)}::text[], ${people.map((p) => p.status)}::text[],
        ${people.map((p) => p.met)}::boolean[])`;
    await tx`insert into attendance_records (session_id, person_id, source_value, is_present)
      select * from unnest(${marks.map((m) => m.session)}::uuid[], ${marks.map((m) => m.person)}::uuid[],
        ${marks.map((m) => m.mark)}::text[], ${marks.map((m) => isPresent(m.mark))}::boolean[])`;
  }
  // A list belongs to a training only when nothing else in the workbook could be meant.
  await tx`
    update attendance_sheets s set batch_id = (
      select case when count(*) = 1 then min(b.id::text)::uuid end from training_batches b
      where b.source = 'ctadel_metrics' and b.archived_at is null
        and b.id not in (select trainings_gone_from_file())
        and lower(regexp_replace(trim(b.course_title), '\s+', ' ', 'g'))
          = lower(regexp_replace(trim(s.title), '\s+', ' ', 'g'))
        and b.start_date <= s.last_date and b.end_date >= s.first_date)
    where s.is_current`;
}

export type AttendanceSummary = {
  id: string;
  title: string;
  row: number;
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

export const attendanceSummaries = (
  tx: Tx,
  {
    like = "%",
    id = null,
    limit = 1000,
    offset = 0,
  }: { like?: string; id?: string | null; limit?: number; offset?: number } = {},
) => tx<AttendanceSummary[]>`
  select s.id, s.title, s.source_row as row, s.first_date::text as first, s.last_date::text as last,
         s.batch_id, a.name as account, b.nominated, b.attended,
         p.people, p.met, n.sessions, m.present
  from attendance_sheets s
  left join training_batches b on b.id = s.batch_id left join account_names a on a.id = b.account_id
  cross join lateral (select count(*)::int as people, count(*) filter (where met_minimum)::int as met
                      from attendance_people where sheet_id = s.id) p
  cross join lateral (select count(*)::int as sessions from training_sessions where sheet_id = s.id) n
  cross join lateral (
    select round(100.0 * count(*) filter (where r.is_present) / nullif(count(*), 0), 1)::float as present
    from training_sessions t join attendance_records r on r.session_id = t.id
    where t.sheet_id = s.id) m
  where s.is_current and (${id}::uuid is null or s.id = ${id}::uuid)
    and (s.title ilike ${like} or a.name ilike ${like})
  order by s.first_date desc, s.source_row desc limit ${limit} offset ${offset}`;

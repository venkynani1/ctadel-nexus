import type { TransactionSql } from "postgres";
import { readBlocks, type AttendanceBlock } from "@/lib/attendance-sheet";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Invented blocks in the layout of the real sheet. */
export const ATTENDANCE_GRID: unknown[][] = [
  ["Kafka  Basics", null, null, null, null, null, null],
  [null, "Emp ID", "Emp Name", day("2026-03-02"), day("2026-03-04"), "Status", "Grade"],
  [null, 1001, "Person One", "Present", "Present", "Yes", "G4"],
  [null, 1002, "Person Two", "No Show", "M.Leave", "No\u00a0", "G5"],
  [null, "Onboarding in Progress", "Person Three", "Present", null, "YES", null],
  [null, null, null, null, null, null, null],
  ["Rust Basics", "EMP_ID ", "NAME", day("2026-04-01"), "status", null, null],
  [null, 1001, "Person One", "Present", "yes", null, null],
];

export async function addVersion(tx: TransactionSql, kind = "ctadel_metrics") {
  const [v] = await tx`
    insert into workbook_versions (workbook_id, version_no, file_name, storage_path, sha256, size_bytes, status)
    select id, 9000 + floor(random() * 90000)::int, 'Metrics.xlsx', gen_random_uuid()::text,
           gen_random_uuid()::text, 1, 'applied'
    from master_workbooks where kind = ${kind} returning id`;
  return v.id as string;
}

export async function addAttendance(tx: TransactionSql, change?: (b: AttendanceBlock[]) => void) {
  const { blocks } = readBlocks(ATTENDANCE_GRID);
  change?.(blocks);
  const version = await addVersion(tx);
  for (const [i, b] of blocks.entries())
    await tx`insert into import_attendance (version_id, position, title, source_row, dates, people, content_hash)
      values (${version}, ${i + 1}, ${b.title}, ${b.row}, ${b.dates}::text[]::date[], ${tx.json(b.people)}, ${b.hash})`;
  await tx`select save_attendance(${version}::uuid)`;
  return blocks;
}

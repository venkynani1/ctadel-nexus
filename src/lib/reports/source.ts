import "server-only";
import type { Tx } from "../db";
import { WORKBOOK_NAMES, type WorkbookKind } from "../workbook";
import { buildReport, monthPeriod, NO_CHOICES, type Choices, type ReportRow } from "./figures";

export type ReportSource = {
  kind: WorkbookKind;
  name: string;
  leftOutSheets: string[];
  version: { no: number; file: string; uploadedAt: Date } | null;
};

export async function reportSource(tx: Tx): Promise<ReportSource> {
  const [s] = await tx`
    select w.kind, r.left_out_sheets from reporting_sources r
    join master_workbooks w on w.id = r.workbook_id where r.report_type = 'monthly'`;
  const [v] = await tx`select * from active_workbook(${s.kind})`;
  return {
    kind: s.kind,
    name: WORKBOOK_NAMES[s.kind as WorkbookKind],
    leftOutSheets: s.left_out_sheets,
    version: v ? { no: v.version_no, file: v.file_name, uploadedAt: v.uploaded_at } : null,
  };
}

/** Every record of the reporting source that is still in its newest file. */
export async function reportRows(tx: Tx, source: ReportSource) {
  const rows = await tx<ReportRow[]>`
    select b.id, b.source_sheet as sheet, b.source_row as row, b.course_title as title,
           c.name as category, b.sub_category as "subCategory", a.name as account, b.location,
           b.trainer_type as "trainerType", b.trainer_name as trainer, b.vendor_name as vendor,
           b.handled_by as "handledBy", b.remarks, b.start_date::text as start, b.end_date::text as end,
           b.start_date_text as "startText", b.end_date_text as "endText",
           b.date_quality as "dateQuality", b.received_month::text as "receivedMonth",
           b.received_text as "receivedText", b.source_status as status, s.report_column as column
    from training_batches b
    left join account_names a on a.id = b.account_id
    left join training_categories c on c.id = b.category_id
    left join status_mappings m on m.source_status = lower(b.source_status)
    left join training_statuses s on s.key = coalesce(b.status_key, m.status_key)
    where b.source = ${source.kind} and b.archived_at is null
      and b.id not in (select trainings_gone_from_file())
      and not (coalesce(b.source_sheet, '') = any(${source.leftOutSheets}))
    order by b.source_sheet, b.source_row`;
  return [...rows];
}

export async function goneFromFile(tx: Tx, kind: WorkbookKind): Promise<number> {
  const [r] = await tx`
    select count(*)::int as n from training_batches
    where source = ${kind} and id in (select trainings_gone_from_file())`;
  return r.n;
}

/** What people chose in the newest report of each period, so a second report agrees with the first. */
export async function lastChoices(tx: Tx, year: number) {
  const rows = await tx<{ month: number | null; choices: Partial<Choices> }[]>`
    select month, choices from report_choices(${year})`;
  const map = new Map<number | null, Choices>();
  for (const r of rows) map.set(r.month, { ...NO_CHOICES, ...r.choices });
  return map;
}

export function monthlyComparison(
  rows: ReportRow[],
  year: number,
  choices: Map<number | null, Choices>,
) {
  return Array.from({ length: 12 }, (_, i) => {
    const { totals, period } = buildReport(rows, monthPeriod(year, i + 1), choices.get(i + 1));
    return { name: period.short.slice(0, 3), ...totals };
  });
}

/** Participants and feedback always come from the Metrics workbook, never from the reporting source. */
export type Participation = {
  name: string;
  trainings: number;
  nominated: number | null;
  attended: number | null;
  /** Attendance uses only trainings that have both counts. */
  bothNominated: number | null;
  bothAttended: number | null;
  rated: number;
  admin: number | null;
  material: number | null;
  trainer: number | null;
  overall: number | null;
};
export async function participation(tx: Tx, year: number): Promise<Participation[]> {
  const rows = await tx`
    select extract(month from end_date)::int as month, count(*)::int as trainings,
           sum(nominated)::int as nominated, sum(attended)::int as attended,
           (sum(nominated) filter (where attended is not null))::int as "bothNominated",
           (sum(attended) filter (where nominated is not null))::int as "bothAttended",
           count(overall_rating)::int as rated, avg(feedback_admin)::float as admin,
           avg(feedback_material)::float as material, avg(feedback_trainer)::float as trainer,
           avg(overall_rating)::float as overall
    from training_batches
    where source = 'ctadel_metrics' and archived_at is null and date_quality = 'exact'
      and extract(year from end_date) = ${year} and coalesce(status_key, '') <> 'cancelled'
      and id not in (select trainings_gone_from_file())
    group by grouping sets ((extract(month from end_date)), ())
    order by month nulls first`;
  return rows
    .filter((r) => r.trainings > 0)
    .map(({ month, ...r }) => ({
      ...(r as Omit<Participation, "name">),
      name: month === null ? "Year" : monthPeriod(year, month).short.slice(0, 3),
    }));
}

/** Years with at least one training that has usable dates, newest first. */
export async function reportYears(tx: Tx, source: ReportSource): Promise<number[]> {
  const rows = await tx`
    select distinct y::int as year from training_batches b,
      generate_series(extract(year from b.start_date)::int, extract(year from b.end_date)::int) y
    where b.source = ${source.kind} and b.archived_at is null and b.date_quality = 'exact'
    order by 1 desc`;
  return rows.map((r) => r.year);
}

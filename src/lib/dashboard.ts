import type { Tx } from "./db";
import { buildReport, COLUMN_KEYS, COLUMNS, groupBy, yearPeriod } from "./reports/figures";
import {
  lastChoices,
  monthlyComparison,
  reportRows,
  reportSource,
  reportYears,
} from "./reports/source";

export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

type Row = { label: string; value: number };

/**
 * Dashboard figures for one calendar year, by the same rules, source and choices as the reports, so
 * the two always agree. Row-level security still applies, so callers must hide figures the user
 * cannot read: without permission a count comes back as zero, not as an error.
 */
export async function trainingFigures(tx: Tx, year: number, today: string) {
  const source = await reportSource(tx);
  const rows = await reportRows(tx, source);
  const choices = await lastChoices(tx, year);
  const report = buildReport(rows, yearPeriod(year), choices.get(null), today);
  const [intake] = await tx`
    select count(*)::int as open from training_requirements r
    join training_statuses s on s.key = r.status_key where r.archived_at is null and s.is_open`;
  const bars = (groups: { name: string; total: number }[]) =>
    groups.map((g) => ({ label: g.name, value: g.total }));
  return {
    source,
    total: report.totals.total,
    completed: report.totals.completed,
    scheduled: report.totals.scheduled,
    undated: rows.filter((r) => r.column && r.dateQuality !== "exact").length,
    // The workbook lists every requirement. Before it is uploaded, only the intake page has any.
    activeRequirements: source.version
      ? rows.filter((r) => r.column && r.column !== "completed" && r.column !== "cancelled").length
      : (intake.open as number),
    months: bars(monthlyComparison(rows, year, choices)),
    accounts: topWithOther(bars(report.accounts)),
    categories: topWithOther(bars(report.categories)),
    statuses: COLUMN_KEYS.map((k) => ({ label: COLUMNS[k], value: report.totals[k] })).filter(
      (s) => s.value > 0,
    ),
    years: await reportYears(tx, source),
  };
}

export async function vendorFigures(tx: Tx, year: number) {
  const [count] = await tx`select count(*)::int as total from vendors where archived_at is null`;
  const rows = await reportRows(tx, await reportSource(tx));
  const counted = buildReport(rows, yearPeriod(year)).counted.filter((r) => r.vendor);
  const engaged = groupBy(counted, (r) => r.vendor!).sort(
    (a, b) => b.total - a.total || a.name.localeCompare(b.name),
  );
  return {
    total: count.total as number,
    engaged: topWithOther(engaged.map((g) => ({ label: g.name, value: g.total }))),
  };
}

export async function enquiryFigures(tx: Tx) {
  const [row] = await tx`
    select (select count(*)::int from vendor_enquiries) as generated,
           (select count(*)::int from enquiry_recipients
            where marked_sent_at is not null and replied_at is null) as pending`;
  return { generated: row.generated as number, pending: row.pending as number };
}

export async function feedbackFigures(tx: Tx, year: number) {
  const [count] = await tx`select count(*)::int as total from training_feedback`;
  const scores = await tx<{ month: number; score: number }[]>`
    select extract(month from end_date)::int as month, round(avg(score), 2)::float as score
    from (select end_date, overall_rating as score from training_batches where archived_at is null
          union all
          -- Reports made from a batch repeat its rating, so only typed-in reports are added.
          select end_date, score_overall from training_feedback where batch_id is null) s
    where score is not null and extract(year from end_date) = ${year}
    group by 1`;
  return {
    total: count.total as number,
    trend: MONTHS.map((label, i) => ({
      label,
      value: scores.find((s) => s.month === i + 1)?.score ?? null,
    })),
  };
}

export async function monthlyReports(tx: Tx): Promise<number> {
  const [row] = await tx`
    select count(*)::int as total from report_runs where report_type = 'monthly' and status = 'ready'`;
  return row.total;
}

/** Keeps the chart short without hiding anything: the tail becomes one "Other" bar. */
export function topWithOther(rows: Row[], keep = 7): Row[] {
  if (rows.length <= keep + 1) return rows;
  const rest = rows.slice(keep);
  return [
    ...rows.slice(0, keep),
    { label: `Other (${rest.length})`, value: rest.reduce((sum, r) => sum + r.value, 0) },
  ];
}

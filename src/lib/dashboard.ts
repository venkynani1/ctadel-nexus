import type { Tx } from "./db";
import { buildReport, yearPeriod } from "./reports/figures";
import { monthlyComparison, reportRows, reportSource, reportYears } from "./reports/source";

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
 * Dashboard figures for one calendar year, by the same rules and source as the reports, so the two
 * always agree.
 */
export async function trainingFigures(tx: Tx, year: number, today: string) {
  const source = await reportSource(tx);
  const rows = await reportRows(tx, source);
  const report = buildReport(rows, yearPeriod(year), today);
  const bars = (groups: { name: string; total: number }[]) =>
    groups.map((g) => ({ label: g.name, value: g.total }));
  return {
    source,
    totals: report.totals,
    months: bars(monthlyComparison(rows, year)),
    accounts: topWithOther(bars(report.accounts)),
    categories: topWithOther(bars(report.categories)),
    years: await reportYears(tx, source),
  };
}

/** The average rating of the trainings that ended in each month, from CTaDel Metrics. */
export async function feedbackTrend(tx: Tx, year: number) {
  const scores = await tx<{ month: number; score: number }[]>`
    select extract(month from end_date)::int as month, round(avg(overall_rating), 2)::float as score
    from training_batches
    where archived_at is null and overall_rating is not null and extract(year from end_date) = ${year}
      and id not in (select trainings_gone_from_file())
    group by 1`;
  return MONTHS.map((label, i) => ({
    label,
    value: scores.find((s) => s.month === i + 1)?.score ?? null,
  }));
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

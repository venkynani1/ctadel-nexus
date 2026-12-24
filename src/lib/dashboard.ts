import type { Tx } from "./db";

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
 * Dashboard figures for one calendar year.
 * A training counts in every month it was active in: start <= month end and end >= month start.
 * Row-level security still applies, so callers must hide figures the user cannot read:
 * without permission a count comes back as zero, not as an error.
 */
export async function trainingFigures(tx: Tx, year: number) {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  // Dates marked suspect (for example an end year of 2004) never reach a chart.
  const active = tx`b.archived_at is null and b.date_quality = 'exact'
                    and b.start_date <= ${to}::date and b.end_date >= ${from}::date`;
  const [totals] = await tx`
    select count(*) filter (where b.status_key = 'completed')::int as completed,
           count(*) filter (where b.status_key = 'scheduled')::int as scheduled
    from training_batches b where ${active}`;
  const [other] = await tx`
    select (select count(*)::int from training_batches
            where archived_at is null and date_quality <> 'exact') as undated,
           (select count(*)::int from training_requirements r
            join training_statuses s on s.key = r.status_key
            where r.archived_at is null and s.is_open) as active_requirements`;
  const months = await tx<{ value: number }[]>`
    select count(b.id)::int as value
    from generate_series(${from}::date, ${to}::date, interval '1 month') m
    left join training_batches b on ${active}
      and b.start_date <= (m + interval '1 month - 1 day')::date and b.end_date >= m::date
    group by m order by m`;
  const accounts = await tx<Row[]>`
    select coalesce(a.name, 'No account') as label, count(*)::int as value
    from training_batches b left join accounts a on a.id = b.account_id
    where ${active} group by 1 order by 2 desc, 1`;
  const categories = await tx<Row[]>`
    select coalesce(c.name, 'No category') as label, count(*)::int as value
    from training_batches b left join training_categories c on c.id = b.category_id
    where ${active} group by 1 order by 2 desc, 1`;
  const statuses = await tx<Row[]>`
    select coalesce(s.label, 'No status') as label, count(*)::int as value
    from training_batches b left join training_statuses s on s.key = b.status_key
    where ${active} group by s.label, s.sort_order order by s.sort_order nulls last`;
  const years = await tx<{ year: number }[]>`
    select distinct y::int as year
    from training_batches b,
         generate_series(extract(year from b.start_date)::int, extract(year from b.end_date)::int) y
    where b.archived_at is null and b.date_quality = 'exact' order by 1 desc`;
  return {
    completed: totals.completed as number,
    scheduled: totals.scheduled as number,
    undated: other.undated as number,
    activeRequirements: other.active_requirements as number,
    months: MONTHS.map((label, i) => ({ label, value: months[i].value })),
    accounts: topWithOther([...accounts]),
    categories: topWithOther([...categories]),
    statuses: [...statuses],
    years: years.map((y) => y.year),
  };
}

export async function vendorFigures(tx: Tx, year: number) {
  const [count] = await tx`select count(*)::int as total from vendors where archived_at is null`;
  const engaged = await tx<Row[]>`
    select v.name as label, count(*)::int as value
    from training_batches b join vendors v on v.id = b.vendor_id
    where b.archived_at is null and b.date_quality = 'exact'
      and b.start_date <= ${`${year}-12-31`}::date and b.end_date >= ${`${year}-01-01`}::date
    group by 1 order by 2 desc, 1`;
  return { total: count.total as number, engaged: topWithOther([...engaged]) };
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

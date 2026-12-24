import "server-only";
import { z } from "zod";
import { attendanceSummaries } from "../attendance";
import type { CurrentUser } from "../auth";
import { dateRange, shortDate, today } from "../dates";
import type { Tx } from "../db";
import { DOCUMENT_KINDS, readFilters, repositoryItems } from "../documents/repository";
import type { Action, Area } from "../modules";
import {
  buildReport,
  COLUMNS,
  groupBy,
  MONTH_NAMES,
  monthPeriod,
  yearPeriod,
  type Totals,
} from "../reports/figures";
import { lastChoices, reportRows, reportSource } from "../reports/source";
import { formatMoney } from "../utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "../workbook";

export const LOOKUPS = [
  "trainings",
  "report_totals",
  "vendor_deliveries",
  "quotations",
  "evaluations",
  "feedback",
  "enquiries",
  "requirements",
  "attendance",
  "documents",
] as const;
const words = z.array(z.string().max(200)).max(20);

/** What the model may ask for. It never writes a query, and every value is checked and bound. */
export const lookupSchema = z.object({
  lookup: z.enum(LOOKUPS),
  course: words,
  account: words,
  vendor: words,
  trainer: words,
  category: words,
  status: words,
  year: z.number().nullable(),
  month: z.number().nullable(),
  upcoming: z.boolean(),
  feedback_missing: z.boolean(),
  workbook: z.enum(["requirement_status", "ctadel_metrics"]).nullable(),
  group_by: z.enum(["month", "account", "category", "vendor", "trainer"]).nullable(),
});
export type Lookup = z.infer<typeof lookupSchema>;

/** Rows as they are shown to the person. The model gets the same text, so the two cannot differ. */
export type LookupResult = {
  title: string;
  columns: string[];
  rows: string[][];
  /** All matches, also those past the limit. */
  total: number;
  notes: string[];
};

const NEEDS: Record<Lookup["lookup"], [Area, Action][]> = {
  trainings: [
    ["dashboard", "view"],
    ["training_reports", "view"],
    ["master_data", "view"],
  ],
  report_totals: [
    ["dashboard", "view"],
    ["training_reports", "view"],
  ],
  vendor_deliveries: [["vendors", "view"]],
  quotations: [["vendor_commercials", "view"]],
  evaluations: [["trainer_evaluation", "view"]],
  feedback: [["training_feedback", "view"]],
  enquiries: [["vendor_enquiry", "view"]],
  requirements: [["vendor_enquiry", "view"]],
  attendance: [["attendance", "view"]],
  documents: [["documents", "view"]],
};
const NAMES: Record<Lookup["lookup"], string> = {
  trainings: "training records",
  report_totals: "training totals",
  vendor_deliveries: "vendor records",
  quotations: "vendor rates and costs",
  evaluations: "trainer evaluations",
  feedback: "training feedback",
  enquiries: "vendor enquiries",
  requirements: "training requirements",
  attendance: "attendance records",
  documents: "documents",
};
const MAX_ROWS = 60;

/** True when any phrase has all its words in the text. Short words such as AI must match whole. */
export function mentions(text: string | null | undefined, phrases: string[]) {
  const asked = phrases.map((p) => p.trim()).filter(Boolean);
  if (!asked.length) return true;
  const have = (text ?? "").toLowerCase().match(/[\p{L}\p{N}+#.&]+/gu) ?? [];
  return asked.some((phrase) =>
    (phrase.toLowerCase().match(/[\p{L}\p{N}+#.&]+/gu) ?? []).every((w) =>
      have.some((h) => (w.length <= 3 ? h === w : h.startsWith(w))),
    ),
  );
}

const table = (
  title: string,
  columns: string[],
  rows: (string | number | null | undefined)[][],
  notes: (string | false | null | undefined)[] = [],
): LookupResult => ({
  title,
  columns,
  rows: rows.slice(0, MAX_ROWS).map((r) => r.map((c) => (c ?? "") + "")),
  total: rows.length,
  notes: notes.filter((n): n is string => Boolean(n)),
});
const average = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? (known.reduce((a, b) => a + b, 0) / known.length).toFixed(2) : null;
};
const collect = <T>(items: T[], key: (item: T) => string | null) => [
  ...Map.groupBy(items, (i) => key(i) ?? "Not recorded"),
];

export async function runLookup(
  tx: Tx,
  user: CurrentUser,
  q: Lookup,
): Promise<LookupResult | { denied: string }> {
  // Row-level security would return nothing. Saying so is better than an answer of zero.
  if (!NEEDS[q.lookup].some(([area, action]) => user.permissions.has(`${area}.${action}`)))
    return { denied: NAMES[q.lookup] };
  return RUN[q.lookup](tx, q, user);
}

const validYear = (y: number | null) =>
  y !== null && Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
function periodOf(q: Lookup) {
  const year = validYear(q.year);
  const month = q.month !== null && Number.isInteger(q.month) && q.month >= 1 && q.month <= 12;
  if (!year && !month) return null;
  const y = year ?? Number(today().slice(0, 4));
  return month ? monthPeriod(y, q.month!) : yearPeriod(y);
}

type Training = {
  title: string;
  account: string | null;
  category: string | null;
  vendor: string | null;
  trainer: string | null;
  start: string | null;
  end: string | null;
  exact: boolean;
  status: string | null;
  nominated: number | null;
  attended: number | null;
  admin: number | null;
  material: number | null;
  delivery: number | null;
  overall: number | null;
};

async function trainings(tx: Tx, kind: WorkbookKind) {
  const source = await reportSource(tx);
  const leftOut = source.kind === kind ? source.leftOutSheets : [];
  const rows = await tx<Training[]>`
    select b.course_title as title, a.name as account, c.name as category, b.vendor_name as vendor,
           b.trainer_name as trainer, b.start_date::text as start, b.end_date::text as end,
           b.date_quality = 'exact' as exact, coalesce(s.label, b.source_status) as status,
           b.nominated, b.attended, b.feedback_admin::float as admin,
           b.feedback_material::float as material, b.feedback_trainer::float as delivery,
           b.overall_rating::float as overall
    from training_batches b left join account_names a on a.id = b.account_id
    left join training_categories c on c.id = b.category_id
    left join training_statuses s on s.key = b.status_key
    where b.source = ${kind} and b.archived_at is null
      and b.id not in (select trainings_gone_from_file())
      and not (coalesce(b.source_sheet, '') = any(${leftOut}))
    order by b.start_date desc nulls last, lower(b.course_title)`;
  return [...rows];
}

/** The rows a question is about, and how many of them have no usable dates. */
function select(rows: Training[], q: Lookup) {
  const period = periodOf(q);
  const matching = rows.filter(
    (r) =>
      mentions(r.title, q.course) &&
      mentions(r.account, q.account) &&
      mentions(r.vendor, q.vendor) &&
      mentions(r.trainer, q.trainer) &&
      mentions(r.category, q.category) &&
      (!q.status.length ||
        q.status.some(
          (s) => s.replace(/\W/g, "").toLowerCase() === r.status?.replace(/\W/g, "").toLowerCase(),
        )),
  );
  const dated = matching.filter((r) => r.exact);
  if (q.upcoming) {
    const open = (r: Training) => !/^(completed|cancelled|closed)$/i.test(r.status ?? "");
    return {
      rows: dated.filter((r) => r.start! > today() && open(r)).reverse(),
      undated: matching.filter((r) => !r.exact && open(r)).length,
      carried: 0,
      when: `starting after ${shortDate(today())}`,
    };
  }
  if (!period) return { rows: matching, undated: 0, carried: 0, when: "all dates" };
  // The same rule as the reports, so a list and a total of one month agree.
  return {
    rows: dated.filter((r) => r.start! >= period.from && r.start! <= period.to),
    undated: matching.length - dated.length,
    carried: dated.filter((r) => r.start! < period.from && r.end! >= period.from).length,
    when: `that began in ${period.label}`,
  };
}
const undatedNote = (n: number) =>
  n > 0 &&
  `${n} matching ${n === 1 ? "training has" : "trainings have"} no complete dates and ${n === 1 ? "is" : "are"} not in this list.`;
const carriedNote = (n: number) =>
  n > 0 &&
  `${n} matching ${n === 1 ? "training" : "trainings"} began earlier and still ran in this period. ${n === 1 ? "It counts" : "They count"} in the month of the start, so ${n === 1 ? "it is" : "they are"} not in this list.`;
const dates = (r: { start: string | null; end: string | null }) =>
  dateRange(r.start, r.end) || "No dates";

const RUN: Record<
  Lookup["lookup"],
  (tx: Tx, q: Lookup, user: CurrentUser) => Promise<LookupResult>
> = {
  async trainings(tx, q, user) {
    const seesScores = user.permissions.has("training_feedback.view");
    const metrics = q.feedback_missing || q.workbook === "ctadel_metrics";
    const kind = metrics ? "ctadel_metrics" : (q.workbook ?? (await reportSource(tx)).kind);
    const found = select(await trainings(tx, kind), q);
    const rows = q.feedback_missing
      ? found.rows.filter((r) => r.status === "Completed" && r.overall === null)
      : found.rows;
    const counts = collect(rows, (r) => r.status).map(([s, list]) => `${s} ${list.length}`);
    const people = kind === "ctadel_metrics";
    return table(
      `Trainings in the ${WORKBOOK_NAMES[kind]} workbook, ${found.when}`,
      [
        "Training",
        "Account",
        "Category",
        "Dates",
        "Status",
        "Trainer",
        ...(people ? ["Nominated", "Attended"] : ["Vendor"]),
        ...(people && seesScores ? ["Overall rating"] : []),
      ],
      rows.map((r) => [
        r.title,
        r.account,
        r.category,
        dates(r),
        r.status,
        r.trainer,
        ...(people ? [r.nominated, r.attended] : [r.vendor]),
        ...(people && seesScores ? [r.overall] : []),
      ]),
      [
        counts.length > 0 && `By status: ${counts.join(", ")}.`,
        q.feedback_missing && "Completed trainings without an overall rating in CTaDel Metrics.",
        undatedNote(found.undated),
        carriedNote(found.carried),
      ],
    );
  },

  async report_totals(tx, q) {
    const source = await reportSource(tx);
    const rows = await reportRows(tx, source);
    const year = validYear(q.year) ?? Number(today().slice(0, 4));
    const choices = await lastChoices(tx, year);
    const line = (name: string, t: Totals) => [
      name,
      t.total,
      t.completed,
      t.ongoing,
      t.scheduled,
      t.wip,
      t.cancelled,
    ];
    const heads = ["Total", ...Object.values(COLUMNS)];
    const month = periodOf(q)?.month ?? null;
    const period = month ? monthPeriod(year, month) : yearPeriod(year);
    const report = buildReport(rows, period, choices.get(month), today());
    const by = q.group_by === "trainer" ? null : q.group_by;
    const note = [
      `Source: ${source.name} workbook, counted as in the reports.`,
      !month && "A training counts once, in the month it began.",
    ];
    if (by && by !== "month") {
      const groups = {
        account: report.accounts,
        category: report.categories,
        vendor: groupBy(
          report.counted.filter((r) => r.vendor),
          (r) => r.vendor!,
        ).sort((a, b) => b.total - a.total),
      }[by];
      return table(
        `Training totals by ${by}, ${period.label}`,
        [by[0].toUpperCase() + by.slice(1), ...heads],
        [...groups.map((g) => line(g.name, g)), line(`All of ${period.label}`, report.totals)],
        note,
      );
    }
    const months = month
      ? []
      : MONTH_NAMES.map((name, i) =>
          line(
            name,
            buildReport(rows, monthPeriod(year, i + 1), choices.get(i + 1), today()).totals,
          ),
        );
    return table(
      `Training totals, ${period.label}`,
      ["Period", ...heads],
      [...months, line(`All of ${period.label}`, report.totals)],
      note,
    );
  },

  async vendor_deliveries(tx, q) {
    const vendors = await tx`
      select v.name, v.specializations,
             (select string_agg(t.full_name, ', ' order by t.full_name) from vendor_trainers x
                join trainers t on t.id = x.trainer_id where x.vendor_id = v.id and t.archived_at is null) as trainers
      from vendors v where v.archived_at is null order by lower(v.name)`;
    const delivered = select(await trainings(tx, "requirement_status"), {
      ...q,
      upcoming: false,
    }).rows.filter((r) => r.vendor && r.status === "Completed");
    const groups = new Map(
      collect(delivered, (r) => r.vendor!.toLowerCase()).map(([k, list]) => [k, list]),
    );
    const lines = [...groups].map(([key, list]) => {
      const v = vendors.find((x) => x.name.toLowerCase() === key);
      return {
        cells: [
          v?.name ?? list[0].vendor,
          list.length,
          [...new Set(list.map((r) => r.title))].slice(0, 5).join("; "),
          list[0].end && shortDate(list[0].end),
          v?.specializations.join(", "),
          v?.trainers,
          v ? "Yes" : "No",
        ],
        n: list.length,
      };
    });
    // A vendor that has the skill on file but no delivery yet still answers the question.
    if (!q.account.length && !q.category.length && !periodOf(q))
      for (const v of vendors)
        if (
          !groups.has(v.name.toLowerCase()) &&
          mentions(v.name, q.vendor) &&
          mentions(v.trainers, q.trainer) &&
          mentions(v.specializations.join(" "), q.course)
        )
          lines.push({
            cells: [v.name, 0, "", "", v.specializations.join(", "), v.trainers, "Yes"],
            n: 0,
          });
    return table(
      "Vendors and the trainings they completed",
      [
        "Vendor",
        "Completed trainings",
        "For example",
        "Latest end date",
        "Specializations",
        "Trainers",
        "In the Vendor Database",
      ],
      lines.sort((a, b) => b.n - a.n).map((l) => l.cells),
      ["Deliveries come from the vendor names in the Training Requirement Status workbook."],
    );
  },

  async quotations(tx, q) {
    const rows = await tx`
      select v.name as vendor, q.course_title as course, q.rate_per_hour as rate, q.lab_cost as lab,
             q.total_cost as total, q.currency, q.quoted_on::text as day, 'Quotation' as source
      from vendor_quotations q join vendors v on v.id = q.vendor_id where q.archived_at is null
      union all
      select coalesce(v.name, b.vendor_name), b.course_title, c.cost_per_hour, null, c.total_cost,
             c.currency, b.start_date::text, 'Cost in the workbook'
      from commercial_records c join training_batches b on b.id = c.batch_id
      left join vendors v on v.id = coalesce(c.vendor_id, b.vendor_id)
      where b.archived_at is null and (c.cost_per_hour is not null or c.total_cost is not null)`;
    const period = periodOf(q);
    const found = rows
      .filter(
        (r) =>
          mentions(r.course, q.course) &&
          mentions(r.vendor, q.vendor) &&
          (!period || (r.day && r.day >= period.from && r.day <= period.to)),
      )
      .sort(
        (a, b) =>
          a.currency.localeCompare(b.currency) ||
          Number(a.rate ?? Infinity) - Number(b.rate ?? Infinity) ||
          0,
      );
    const money = (v: string | null, currency: string) =>
      v === null ? "" : formatMoney(v, currency);
    return table(
      "Vendor rates, lowest hourly rate first",
      ["Vendor", "Course", "Per hour", "Lab cost", "Total", "Currency", "Date", "Source"],
      found.map((r) => [
        r.vendor ?? "Not recorded",
        r.course,
        money(r.rate, r.currency),
        money(r.lab, r.currency),
        money(r.total, r.currency),
        r.currency,
        r.day && shortDate(r.day),
        r.source,
      ]),
      [
        new Set(found.map((r) => r.currency)).size > 1 &&
          "Rates in different currencies are not converted, so compare them only within one currency.",
      ],
    );
  },

  async evaluations(tx, q) {
    const period = periodOf(q);
    const rows = (
      await tx`
        select e.trainer_name as trainer, coalesce(v.name, e.vendor_name) as vendor,
               e.course_title as course, e.evaluated_on::text as day, e.decision,
               (select avg(r.rating::numeric)::float from evaluation_ratings r
                where r.evaluation_id = e.id and r.rating in ('5', '4', '3', '1')) as rating
        from trainer_evaluations e left join vendors v on v.id = e.vendor_id
        order by e.evaluated_on desc`
    ).filter(
      (r) =>
        mentions(r.course, q.course) &&
        mentions(r.vendor, q.vendor) &&
        mentions(r.trainer, q.trainer) &&
        (!period || (r.day >= period.from && r.day <= period.to)),
    );
    if (q.group_by === "vendor" || q.group_by === "trainer") {
      const by = q.group_by;
      const groups = collect(rows, (r) => r[by]).map(([name, list]) => ({
        name,
        list,
        rating: average(list.map((r) => r.rating)),
      }));
      return table(
        `Trainer evaluations by ${by}, highest average first`,
        [by === "vendor" ? "Vendor" : "Trainer", "Average rating", "Evaluations", "Approved"],
        groups
          .sort((a, b) => Number(b.rating ?? 0) - Number(a.rating ?? 0))
          .map((g) => [
            g.name,
            g.rating ?? "Not rated yet",
            g.list.length,
            g.list.filter((r) => r.decision === "approve").length,
          ]),
        ["Each evaluation is the average of its ratings, out of 5."],
      );
    }
    return table(
      "Trainer evaluations",
      ["Trainer", "Vendor", "Course", "Date", "Average rating", "Decision"],
      rows.map((r) => [
        r.trainer,
        r.vendor,
        r.course,
        shortDate(r.day),
        r.rating?.toFixed(2) ?? "Not rated yet",
        r.decision ?? "Open",
      ]),
      ["Ratings are averages out of 5."],
    );
  },

  async feedback(tx, q) {
    const found = select(await trainings(tx, "ctadel_metrics"), { ...q, upcoming: false });
    const rated = found.rows.filter((r) =>
      [r.admin, r.material, r.delivery, r.overall].some((v) => v !== null),
    );
    // Reports made from a batch repeat its scores, so only typed-in reports add rows.
    const typed = select(
      (
        await tx<Training[]>`
          select course_title as title, null as account, null as category, null as vendor,
                 trainer_name as trainer, start_date::text as start, end_date::text as end,
                 start_date is not null and end_date is not null as exact, 'Completed' as status,
                 participants as nominated, null as attended, score_admin::float as admin,
                 score_material::float as material, score_trainer::float as delivery,
                 score_overall::float as overall
          from training_feedback where batch_id is null order by created_at desc`
      ).slice(),
      { ...q, upcoming: false },
    ).rows;
    const rows = [...rated, ...typed];
    if (q.group_by && q.group_by !== "month" && q.group_by !== "vendor") {
      const by = q.group_by;
      return table(
        `Average feedback by ${by}, highest overall first`,
        [by[0].toUpperCase() + by.slice(1), "Overall", "Trainer delivery", "Trainings with scores"],
        collect(rows, (r) => r[by])
          .map(([name, list]) => [
            name,
            average(list.map((r) => r.overall)),
            average(list.map((r) => r.delivery)),
            list.length,
          ])
          .sort((a, b) => Number(b[1] ?? 0) - Number(a[1] ?? 0)),
        ["Scores are out of 5."],
      );
    }
    const comments = (
      await tx`select course_title, trainer_name, unnest(comments) as comment from training_feedback
               order by created_at desc`
    ).filter((c) => mentions(c.course_title, q.course) && mentions(c.trainer_name, q.trainer));
    return table(
      `Training feedback, ${found.when}`,
      [
        "Training",
        "Account",
        "Trainer",
        "Dates",
        "Administration",
        "Material",
        "Trainer delivery",
        "Overall",
      ],
      rows.map((r) => [
        r.title,
        r.account,
        r.trainer,
        dates(r),
        r.admin,
        r.material,
        r.delivery,
        r.overall,
      ]),
      [
        "Scores are out of 5.",
        undatedNote(found.undated),
        carriedNote(found.carried),
        !q.account.length &&
          comments.length > 0 &&
          `Comments in the reports made here: ${comments
            .slice(0, 15)
            .map((c) => `"${c.comment}" (${c.course_title})`)
            .join("; ")}`,
      ],
    );
  },

  async enquiries(tx, q) {
    const period = periodOf(q);
    const rows = (
      await tx`
        select r.course_title as course, a.name as account, v.name as vendor,
               (e.created_at at time zone 'Asia/Kolkata')::date::text as day,
               case when x.replied_at is not null then 'Replied'
                    when x.marked_sent_at is not null then 'Sent, waiting for a reply'
                    else 'Draft' end as state
        from enquiry_recipients x join vendor_enquiries e on e.id = x.enquiry_id
        join training_requirements r on r.id = e.requirement_id
        left join account_names a on a.id = r.account_id
        left join vendor_contacts c on c.id = x.contact_id left join vendors v on v.id = c.vendor_id
        order by e.created_at desc`
    ).filter(
      (r) =>
        mentions(r.course, q.course) &&
        mentions(r.account, q.account) &&
        mentions(r.vendor, q.vendor) &&
        (!period || (r.day >= period.from && r.day <= period.to)),
    );
    const counts = collect(rows, (r) => r.state).map(([s, list]) => `${s} ${list.length}`);
    return table(
      "Vendor enquiries",
      ["Course", "Account", "Vendor", "Written on", "State"],
      rows.map((r) => [r.course, r.account, r.vendor, shortDate(r.day), r.state]),
      [counts.length > 0 && `By state: ${counts.join(". ")}.`],
    );
  },

  async requirements(tx, q) {
    const rows = (
      await tx`
        select r.course_title as course, a.name as account, r.tentative_start::text as start,
               r.tentative_end::text as end, r.dates_text, r.duration_text, r.participants, r.mode,
               s.label as status, coalesce(s.is_open, true) as open
        from training_requirements r left join account_names a on a.id = r.account_id
        left join training_statuses s on s.key = r.status_key
        where r.archived_at is null order by r.tentative_start nulls last, r.created_at desc`
    ).filter(
      (r) =>
        mentions(r.course, q.course) && mentions(r.account, q.account) && (!q.upcoming || r.open),
    );
    return table(
      "Requirements entered under Vendor Enquiry AI",
      ["Course", "Account", "Tentative dates", "Duration", "Participants", "Mode", "Status"],
      rows.map((r) => [
        r.course,
        r.account,
        dateRange(r.start, r.end) || r.dates_text || "Not provided",
        r.duration_text,
        r.participants,
        r.mode,
        r.status ?? "Open",
      ]),
    );
  },

  async attendance(tx, q) {
    const period = periodOf(q);
    const rows = (await attendanceSummaries(tx)).filter(
      (r) =>
        mentions(r.title, q.course) &&
        mentions(r.account ?? r.title, q.account) &&
        (!period || (r.first <= period.to && r.last >= period.from)),
    );
    return table(
      "Attendance lists in CTaDel Metrics",
      ["Training", "Account", "Session dates", "Sessions", "People", "Met the minimum", "Present"],
      rows.map((r) => [
        r.title,
        r.account,
        dateRange(r.first, r.last),
        r.sessions,
        r.people,
        r.met,
        r.present === null ? "Not marked" : `${r.present}%`,
      ]),
    );
  },

  async documents(tx, q) {
    const period = periodOf(q);
    const rows = (await repositoryItems(tx, readFilters({}), 5000)).filter(
      (r) =>
        mentions(`${r.name} ${r.course ?? ""}`, q.course) &&
        mentions(r.account ?? r.name, q.account) &&
        mentions(r.vendor ?? r.name, q.vendor) &&
        mentions(r.trainer ?? r.name, q.trainer) &&
        (!period ||
          (r.created_at.toISOString().slice(0, 10) >= period.from &&
            r.created_at.toISOString().slice(0, 10) <= period.to)),
    );
    return table(
      "Documents in the repository",
      ["Name", "Kind", "Account", "Vendor", "Trainer", "Created"],
      rows.map((r) => [
        r.name,
        DOCUMENT_KINDS[r.kind],
        r.account,
        r.vendor,
        r.trainer,
        shortDate(r.created_at.toISOString().slice(0, 10)),
      ]),
    );
  },
};

/** The names on file, so the model can turn "Freddie" or a typing error into a real one. */
export async function knownNames(tx: Tx, user: CurrentUser) {
  const [row] = await tx<{ accounts: string[]; categories: string[]; vendors: string[] }[]>`
    select coalesce((select array_agg(distinct name) from account_names), '{}') as accounts,
           coalesce((select array_agg(name order by sort_order) from training_categories), '{}') as categories,
           coalesce((select array_agg(name order by name) from vendors where archived_at is null), '{}') as vendors`;
  return {
    accounts: row.accounts.slice(0, 400),
    categories: row.categories,
    vendors: user.permissions.has("vendors.view") ? row.vendors.slice(0, 400) : [],
  };
}

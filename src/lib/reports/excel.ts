import {
  COLUMN_KEYS,
  COLUMNS,
  NO_ACCOUNT,
  NO_CATEGORY,
  reconcile,
  type Column,
  type CountedRow,
  type Group,
  type Report,
  type ReportRow,
  type Totals,
} from "./figures";
import type { Participation, ReportSource } from "./source";
import { columnName, dateNumber, writeXlsx, type Cell, type Sheet, type StyleName } from "./xlsx";

export type ReportFacts = {
  report: Report;
  source: Pick<ReportSource, "name" | "version">;
  gone: number;
  /** Annual reports only. */
  months?: Group[];
  participation?: Participation[];
};

const DETAIL = "Detailed Training Records";
const ACCOUNTS = "Account-wise Summary";
const CATEGORIES = "Category-wise Summary";
const c = (value: Cell["value"], style: StyleName = "cell", formula?: string): Cell => ({
  value,
  style,
  formula,
});
const heads = (names: string[]) => names.map((n) => c(n, "head"));
const statusTones = Object.fromEntries(COLUMN_KEYS.map((k) => [k, COLUMNS[k]]));
const date = (iso: string | null, text: string | null = null) =>
  iso ? c(dateNumber(iso), "date") : c(text);

export const day = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(d);
export const sourceLine = ({ source }: Pick<ReportFacts, "source">) =>
  source.version
    ? `Source: ${source.name} workbook, version ${source.version.no}, uploaded ${day(source.version.uploadedAt)}`
    : `Source: ${source.name} workbook`;
export const basisLine = ({ period }: Report) =>
  period.type === "monthly"
    ? `Trainings that ran at any time in ${period.label}, with their status at month end`
    : `Trainings that ran at any time in ${period.label}`;

const DETAIL_COLUMNS: [string, number, (r: CountedRow) => Cell][] = [
  ["Category", 16, (r) => c(r.category)],
  ["Sub-category", 14, (r) => c(r.subCategory)],
  ["Training name", 46, (r) => c(r.title, "strong")],
  ["Account", 22, (r) => c(r.account)],
  ["Location", 14, (r) => c(r.location)],
  ["Trainer type", 11, (r) => c(r.trainerType)],
  ["Start date", 13, (r) => date(r.start, r.startText)],
  ["End date", 13, (r) => date(r.end, r.endText)],
  ["Status in workbook", 13, (r) => c(r.status)],
  ["Status in report", 13, (r) => c(COLUMNS[r.column])],
  ["Trainer", 20, (r) => c(r.trainer)],
  ["Vendor", 20, (r) => c(r.vendor)],
  ["Handled by", 18, (r) => c(r.handledBy)],
  ["Remarks", 32, (r) => c(r.remarks)],
  [
    "Requirement received",
    13,
    (r) => (r.receivedMonth ? c(dateNumber(r.receivedMonth), "month") : c(r.receivedText)),
  ],
  ["Began earlier", 10, (r) => c(r.carriedOver ? "Yes" : null)],
  ["Sheet", 14, (r) => c(r.sheet)],
  ["Row", 7, (r) => c(r.row, "number")],
];
const letter = (name: string) => columnName(DETAIL_COLUMNS.findIndex(([n]) => n === name));
const DETAIL_HEAD = 4;

/** Ranges of the detail sheet. SUMPRODUCT compares exactly, so a "*" in a name is not a wildcard. */
const countWhere = (rows: number, name: string | null, by: string, column: Column | null) => {
  const range = (l: string) =>
    `'${DETAIL}'!$${l}$${DETAIL_HEAD + 1}:$${l}$${DETAIL_HEAD + Math.max(rows, 1)}`;
  const tests = [
    ...(name ? [`(${range(letter(by))}=${name})`] : []),
    column
      ? `(${range(letter("Status in report"))}="${COLUMNS[column]}")`
      : `(${range(letter("Training name"))}<>"")`,
  ];
  return `SUMPRODUCT(${tests.join("*")}*1)`;
};

function groupTable(rows: number, groups: Group[], by: string, blankName: string, at: number) {
  const body = groups.map((g, i): Cell[] => {
    const line = at + 1 + i;
    // A blank in the detail sheet is shown here in words, so its formula looks for the blank.
    const name = g.name === blankName ? '""' : `$A${line}`;
    return [
      c(g.name, "strong"),
      c(g.total, "number", countWhere(rows, name, by, null)),
      ...COLUMN_KEYS.map((k) => c(g[k], "number", countWhere(rows, name, by, k))),
      c(g.completed / g.total, "percent", `IF(B${line}=0,0,C${line}/B${line})`),
    ];
  });
  const last = at + groups.length;
  const sum = (key: keyof Totals, i: number) => {
    const l = columnName(i);
    const value = groups.reduce((n, g) => n + g[key], 0);
    return c(value, "total", groups.length ? `SUM(${l}${at + 1}:${l}${last})` : undefined);
  };
  const totals = (["total", ...COLUMN_KEYS] as const).map((k, i) => sum(k, i + 1));
  const share = Number(totals[1].value) / (Number(totals[0].value) || 1);
  return [
    heads([by, "Total", ...COLUMN_KEYS.map((k) => COLUMNS[k]), "Completed %"]),
    ...body,
    [
      c("Total", "totalText"),
      ...totals,
      c(share, "totalPercent", `IF(B${last + 1}=0,0,C${last + 1}/B${last + 1})`),
    ],
  ];
}

function summarySheet(facts: ReportFacts): Sheet {
  const { report: r } = facts;
  const n = r.counted.length;
  const measure = (label: string, value: number, formula?: string) => [
    c(label, "strong"),
    c(value, "number", formula),
  ];
  const carried = r.counted.filter((x) => x.carriedOver).length;
  const rows: Sheet["rows"] = [
    [c(`Training report, ${r.period.label}`, "title")],
    [c(basisLine(r), "subtitle")],
    [c(sourceLine(facts), "subtitle")],
    [],
    [c("Totals", "section")],
    heads(["Measure", "Trainings"]),
    measure("Total requirements", r.totals.total, countWhere(n, null, "", null)),
    measure("Completed", r.totals.completed, countWhere(n, null, "", "completed")),
    measure("On Going / Scheduled", r.totals.ongoing + r.totals.scheduled, "B10+B11"),
    measure("   On Going", r.totals.ongoing, countWhere(n, null, "", "ongoing")),
    measure("   Scheduled", r.totals.scheduled, countWhere(n, null, "", "scheduled")),
    measure("WIP", r.totals.wip, countWhere(n, null, "", "wip")),
    measure("Cancelled", r.totals.cancelled, countWhere(n, null, "", "cancelled")),
    measure(
      `Began before ${r.period.label}`,
      carried,
      `SUMPRODUCT(('${DETAIL}'!$${letter("Began earlier")}$${DETAIL_HEAD + 1}:$${letter("Began earlier")}$${DETAIL_HEAD + Math.max(n, 1)}="Yes")*1)`,
    ),
    [],
    [c("By category", "section")],
  ];
  rows.push(...groupTable(n, r.categories, "Category", NO_CATEGORY, rows.length + 1));
  rows.push(
    [],
    [c(`Requirements received in ${r.period.label}`, "section")],
    [
      c(
        "A different measure: the month the requirement came in, not the month the training ran. Do not add it to the totals above.",
        "subtitle",
      ),
    ],
    heads(["Status in workbook", "Requirements"]),
    ...COLUMN_KEYS.map((k) => measure(COLUMNS[k], r.received.counted[k])),
    measure("Other statuses", r.received.other),
    [c("Total", "totalText"), c(r.received.counted.total + r.received.other, "total")],
  );
  return { name: "Executive Summary", widths: [34, 14, 13, 13, 13, 13, 13, 13], rows };
}

function detailSheet({ report: r }: ReportFacts): Sheet {
  const last = DETAIL_HEAD + Math.max(r.counted.length, 1);
  const range = (l: string) => `${l}${DETAIL_HEAD + 1}:${l}${last}`;
  return {
    name: DETAIL,
    widths: DETAIL_COLUMNS.map(([, w]) => w),
    rows: [
      [c(`Training records, ${r.period.label}`, "title")],
      [
        c(
          "A training completed after the period ended is On Going in the report. Its status in the workbook is next to it.",
          "subtitle",
        ),
      ],
      [],
      heads(DETAIL_COLUMNS.map(([n]) => n)),
      ...r.counted.map((row) => DETAIL_COLUMNS.map(([, , cell]) => cell(row))),
    ],
    freeze: DETAIL_HEAD,
    filter: `A${DETAIL_HEAD}:${columnName(DETAIL_COLUMNS.length - 1)}${last}`,
    tones: [{ range: range(letter("Status in report")), when: statusTones }],
  };
}

function groupSheet(facts: ReportFacts, name: string, by: "Account" | "Category"): Sheet {
  const { report: r } = facts;
  const account = by === "Account";
  const groups = account ? r.accounts : r.categories;
  const rows: Sheet["rows"] = [
    [c(`${by}-wise summary, ${r.period.label}`, "title")],
    [c(basisLine(r), "subtitle")],
    [],
    ...groupTable(r.counted.length, groups, by, account ? NO_ACCOUNT : NO_CATEGORY, 4),
  ];
  return {
    name,
    widths: [34, 11, 13, 13, 13, 13, 13, 13],
    rows,
    freeze: 4,
    filter: `A4:H${4 + Math.max(groups.length, 1)}`,
  };
}

function qualitySheet(facts: ReportFacts): Sheet {
  const { report: r } = facts;
  const sum = (groups: Group[]) => groups.reduce((n, g) => n + g.total, 0);
  const statuses = COLUMN_KEYS.reduce((n, k) => n + r.totals[k], 0);
  const lastAccount = 5 + r.accounts.length;
  const lastCategory = 5 + r.categories.length;
  const compare = (label: string, value: number, formula: string, line: number) => [
    c(label, "strong"),
    c(value, "number", formula),
    c(value - r.totals.total, "number", `B${line}-$B$6`),
    c(value === r.totals.total ? "OK" : "Check", "cell", `IF(C${line}=0,"OK","Check")`),
  ];
  const summary = "'Executive Summary'!";
  const rows: Sheet["rows"] = [
    [c(`Data quality, ${r.period.label}`, "title")],
    [c(sourceLine(facts), "subtitle")],
    [],
    [c("Do the totals agree?", "section")],
    heads(["Total from", "Trainings", "Difference", "Result"]),
    compare("Headline", r.totals.total, `${summary}B7`, 6),
    compare(
      "Statuses added up",
      statuses,
      `${summary}B8+${summary}B9+${summary}B12+${summary}B13`,
      7,
    ),
    compare("Categories added up", sum(r.categories), `'${CATEGORIES}'!B${lastCategory}`, 8),
    compare("Accounts added up", sum(r.accounts), `'${ACCOUNTS}'!B${lastAccount}`, 9),
    [],
    [c("What to check", "section")],
    heads(["Check", "Rows", "Finding"]),
    ...r.checks.map((k) => [c(k.name, "strong"), c(k.rows.length, "number"), c(k.message)]),
    ...(facts.gone
      ? [
          [
            c("Workbook", "strong"),
            c(facts.gone, "number"),
            c("Trainings no longer in the workbook, in any period. They are kept but not counted."),
          ],
        ]
      : []),
  ];
  if (!r.checks.length && !facts.gone) rows.push([c("Nothing to check"), c(0, "number"), c(null)]);
  rows.push([], [c("Rows behind these findings", "section")]);
  const at = rows.length + 1;
  const reasons = new Map(r.candidates.map((x) => [x.row.id, x.reason]));
  const found = r.checks.flatMap((k) => k.rows.map((row) => ({ check: k.name, row })));
  const why = (check: string, row: ReportRow) =>
    check === "Dates" ? (reasons.get(row.id) ?? null) : null;
  rows.push(
    heads([
      "Check",
      "Sheet",
      "Row",
      "Status",
      "Training name",
      "Account",
      "Start",
      "End",
      "Detail",
    ]),
    ...found.map(({ check, row }) => [
      c(check, "strong"),
      c(row.sheet),
      c(row.row, "number"),
      c(row.status),
      c(row.title),
      c(row.account),
      date(row.start, row.startText),
      date(row.end, row.endText),
      c(why(check, row)),
    ]),
  );
  return {
    name: "Data Quality",
    widths: [24, 15, 60, 14, 44, 20, 13, 13, 46],
    rows,
    filter: found.length ? `A${at}:I${at + found.length}` : undefined,
    tones: [{ range: "D6:D9", when: { good: "OK", bad: "Check" } }],
  };
}

function monthsSheet({ report: r, months = [] }: ReportFacts): Sheet {
  return {
    name: "Monthly Comparison",
    widths: [16, 11, 13, 13, 13, 13, 13],
    rows: [
      [c(`Monthly comparison, ${r.period.label}`, "title")],
      [
        c(
          "Each month as in its own report. A training that ran in two months is in both, so the months do not add up to the year.",
          "subtitle",
        ),
      ],
      [],
      heads(["Month", "Total", ...COLUMN_KEYS.map((k) => COLUMNS[k])]),
      ...months.map((m, i) => [
        c(m.name, "strong"),
        c(m.total, "number", `SUM(C${i + 5}:G${i + 5})`),
        ...COLUMN_KEYS.map((k) => c(m[k], "number")),
      ]),
    ],
    freeze: 4,
  };
}

function participationSheet({ report: r, participation: list = [] }: ReportFacts): Sheet {
  const line = (p: Participation) => [
    c(p.name, "strong"),
    c(p.trainings, "number"),
    c(p.nominated, "number"),
    c(p.attended, "number"),
    c(p.bothNominated ? (p.bothAttended ?? 0) / p.bothNominated : null, "percent"),
    c(p.rated, "number"),
    ...[p.admin, p.material, p.trainer, p.overall].map((v) =>
      c(v === null ? null : Math.round(v * 100) / 100, "score"),
    ),
  ];
  return {
    name: "Participants and Feedback",
    widths: [16, 11, 12, 12, 13, 11, 15, 15, 15, 12],
    rows: [
      [c(`Participants and feedback, ${r.period.label}`, "title")],
      [
        c(
          "Source: CTaDel Metrics workbook, by the month a training ended. It lists other trainings than the rest of this report, so do not compare the counts.",
          "subtitle",
        ),
      ],
      [
        c(
          "Attendance uses only trainings with both counts. Scores are the average of trainings that have a score.",
          "subtitle",
        ),
      ],
      heads([
        "Month",
        "Trainings",
        "Nominated",
        "Attended",
        "Attendance",
        "Rated",
        "Administration",
        "Design",
        "Trainer",
        "Overall",
      ]),
      ...[...list.filter((p) => p.name !== "Year"), ...list.filter((p) => p.name === "Year")].map(
        line,
      ),
    ],
    freeze: 4,
  };
}

export function reportExcel(facts: ReportFacts): Buffer {
  const problems = reconcile(facts.report);
  if (problems.length) throw new Error(`Totals do not agree: ${problems.join(" ")}`);
  return writeXlsx(
    [
      summarySheet(facts),
      detailSheet(facts),
      groupSheet(facts, ACCOUNTS, "Account"),
      groupSheet(facts, CATEGORIES, "Category"),
      ...(facts.months ? [monthsSheet(facts)] : []),
      ...(facts.participation?.length ? [participationSheet(facts)] : []),
      qualitySheet(facts),
    ],
    `Training report ${facts.report.period.label}`,
  );
}

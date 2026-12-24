import { keywords } from "../matching";

/** The columns a status can count in, in the order the reports show them. */
export const COLUMNS = {
  completed: "Completed",
  ongoing: "On Going",
  scheduled: "Scheduled",
  wip: "WIP",
  cancelled: "Cancelled",
} as const;
export type Column = keyof typeof COLUMNS;
export const COLUMN_KEYS = Object.keys(COLUMNS) as Column[];

/** The categories of the monthly presentation come first, in its order. */
const CATEGORY_ORDER = ["demand based", "ctadel", "mavericks", "od", "competency"];

export type ReportRow = {
  id: string;
  sheet: string | null;
  row: number | null;
  title: string;
  category: string | null;
  subCategory: string | null;
  account: string | null;
  location: string | null;
  trainerType: string | null;
  trainer: string | null;
  vendor: string | null;
  handledBy: string | null;
  remarks: string | null;
  start: string | null;
  end: string | null;
  startText: string | null;
  endText: string | null;
  dateQuality: "exact" | "month_only" | "missing" | "suspect";
  /** First day of the month the requirement came in. */
  receivedMonth: string | null;
  receivedText: string | null;
  /** Exactly as written in the workbook. */
  status: string | null;
  /** Where that status counts, or null when it is not counted. */
  column: Column | null;
};
export type CountedRow = ReportRow & {
  column: Column;
  /** Set when the training was completed after the period, so at its end it was still running. */
  ranOn: boolean;
};
export type Candidate = { row: ReportRow; reason: string };
export type Pair = { first: CountedRow; second: CountedRow };
export type Check = { name: string; message: string; rows: ReportRow[] };
export type Totals = Record<Column, number> & { total: number };
export type Group = Totals & { name: string };

export type Period = {
  type: "monthly" | "annual";
  year: number;
  month: number | null;
  from: string;
  to: string;
  /** "October 2026" or "2026". */
  label: string;
  /** "Oct 2026" or "2026". */
  short: string;
};
export type Choices = { add: string[]; leaveOut: string[]; note: string };
export const NO_CHOICES: Choices = { add: [], leaveOut: [], note: "" };

const LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const MONTH_NAMES = LONG;

export function monthPeriod(year: number, month: number): Period {
  const mm = String(month).padStart(2, "0");
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    type: "monthly",
    year,
    month,
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${last}`,
    label: `${LONG[month - 1]} ${year}`,
    short: `${LONG[month - 1].slice(0, 3)} ${year}`,
  };
}
export const yearPeriod = (year: number): Period => ({
  type: "annual",
  year,
  month: null,
  from: `${year}-01-01`,
  to: `${year}-12-31`,
  label: String(year),
  short: String(year),
});

const flat = (v: string | null) => (v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const nameMonth = (v: string | null) => {
  const i = LONG.findIndex((m) => m.slice(0, 3).toLowerCase() === flat(v).slice(0, 3));
  return /^[a-z]{3,9}$/.test(flat(v)) && i >= 0 ? i + 1 : null;
};
const index = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

/** The team counts a training once, in the month it began, as in its November 2026 presentation. */
export const beganIn = (r: ReportRow, p: Period) =>
  r.dateQuality === "exact" && r.start! >= p.from && r.start! <= p.to;
const stillRunningIn = (r: ReportRow, p: Period) =>
  r.dateQuality === "exact" && r.start! < p.from && r.end! >= p.from;

const cameInDuring = (r: ReportRow, p: Period) =>
  r.receivedMonth !== null && r.receivedMonth >= p.from && r.receivedMonth <= p.to;
/** The rows that can change a report of this period. */
export const relevantRows = (rows: ReportRow[], p: Period) =>
  rows.filter(
    (r) => beganIn(r, p) || stillRunningIn(r, p) || cameInDuring(r, p) || candidateReason(r, p),
  );

/**
 * Why a training without usable dates may belong to this period. The app never assigns a date: a
 * person decides. A month name takes the first such month from the received month on.
 */
export function candidateReason(r: ReportRow, p: Period): string | null {
  if (r.dateQuality === "exact") return null;
  const from = index(p.from);
  const to = index(p.to);
  const inside = (i: number) => i >= from && i <= to;
  if (r.dateQuality === "suspect")
    return [r.start, r.end].some((d) => d && inside(index(d)))
      ? `Dates look wrong: ${r.start} to ${r.end}`
      : null;
  const received = r.receivedMonth ? index(r.receivedMonth) : null;
  // Only the start decides. The end helps when nothing is known about the start.
  const real = r.start ?? (r.startText ? null : r.end);
  if (real && inside(index(real)))
    return `Dates are not complete: ${r.start ?? r.startText ?? "blank"} to ${r.end ?? r.endText ?? "blank"}`;
  const text = nameMonth(r.startText) ? r.startText : r.endText;
  const month = r.start ? null : nameMonth(text);
  if (month) {
    // Without a received month (a December that fits two years), either year is possible.
    const years = [p.year - 1, p.year];
    const possible = years
      .map((y) => y * 12 + month - 1)
      .filter((i) => received === null || (i >= received && i < received + 12));
    if (possible.some(inside)) return `The sheet gives only the month name ${text}`;
  }
  const open = r.column === "wip" || r.column === "ongoing" || r.column === "scheduled";
  const cameIn =
    received !== null
      ? inside(received)
      : p.type === "annual" || (p.month === 12 && nameMonth(r.receivedText) === 12);
  return open && cameIn && !nameMonth(r.startText) && !nameMonth(r.endText) && !r.start && !r.end
    ? `Came in ${r.receivedText ?? "without a month"} and has no dates yet`
    : null;
}

export const emptyTotals = (): Totals => ({
  total: 0,
  completed: 0,
  ongoing: 0,
  scheduled: 0,
  wip: 0,
  cancelled: 0,
});
export function totalsOf(rows: { column: Column }[]): Totals {
  const t = emptyTotals();
  for (const r of rows) {
    t.total++;
    t[r.column]++;
  }
  return t;
}
export function groupBy<T extends { column: Column }>(rows: T[], name: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const r of rows) groups.set(name(r), [...(groups.get(name(r)) ?? []), r]);
  return [...groups].map(([n, list]): Group => ({ name: n, ...totalsOf(list) }));
}

export const NO_ACCOUNT = "No account in the sheet";
export const NO_CATEGORY = "No category in the sheet";
const categoryRank = (name: string) => {
  const i = CATEGORY_ORDER.indexOf(name.toLowerCase());
  return i < 0 ? CATEGORY_ORDER.length : i;
};

/** Same start date, and one title holds the other's words. Two rows on one sheet need the same place. */
function sameTraining(a: ReportRow, b: ReportRow) {
  if (!a.start || a.start !== b.start) return false;
  if (a.sheet === b.sheet)
    return (
      flat(a.title) === flat(b.title) &&
      flat(a.account ?? a.location) === flat(b.account ?? b.location) &&
      flat(a.trainer) === flat(b.trainer)
    );
  const [x, y] = [keywords(a.title), keywords(b.title)];
  const [small, large] = x.size <= y.size ? [x, y] : [y, x];
  // "AI in SDLC" is not the same as every longer title with those words.
  return small.size * 2 >= large.size && small.size > 0 && [...small].every((w) => large.has(w));
}

export type Report = {
  period: Period;
  counted: CountedRow[];
  totals: Totals;
  categories: Group[];
  accounts: Group[];
  /** Began earlier and still ran in the period. Named, but counted in the month they began. */
  continuing: ReportRow[];
  /** Began in the period, but the status is not one the report counts. */
  otherStatus: ReportRow[];
  candidates: Candidate[];
  duplicates: Pair[];
  leftOut: ReportRow[];
  received: { counted: Totals; other: number };
  checks: Check[];
};

/** Everything a report shows, from the source rows and the person's choices. */
export function buildReport(
  rows: ReportRow[],
  period: Period,
  choices: Choices = NO_CHOICES,
  today = new Date().toISOString().slice(0, 10),
): Report {
  const add = new Set(choices.add);
  const drop = new Set(choices.leaveOut);
  const candidates: Candidate[] = [];
  const continuing: ReportRow[] = [];
  const otherStatus: ReportRow[] = [];
  const leftOut: ReportRow[] = [];
  const all: CountedRow[] = [];
  for (const r of rows) {
    const reason = candidateReason(r, period);
    const began = beganIn(r, period);
    if (r.column && stillRunningIn(r, period)) continuing.push(r);
    if (!began && !reason) continue;
    if (!r.column) {
      otherStatus.push(r);
      continue;
    }
    if (reason) candidates.push({ row: r, reason });
    if (!began && !add.has(r.id)) continue;
    const ranOn = began && r.column === "completed" && r.end! > period.to;
    all.push({
      ...r,
      column: ranOn ? "ongoing" : r.column,
      ranOn,
    });
  }
  const duplicates: Pair[] = [];
  const byStart = new Map<string, CountedRow[]>();
  for (const r of all) {
    if (!r.start) continue;
    for (const other of byStart.get(r.start) ?? [])
      if (sameTraining(other, r)) duplicates.push({ first: other, second: r });
    byStart.set(r.start, [...(byStart.get(r.start) ?? []), r]);
  }
  // Only the second of a listed pair can be left out, so nothing else can be hidden from a report.
  const removable = new Set(duplicates.map((d) => d.second.id));
  const counted = all.filter((r) => {
    if (!drop.has(r.id) || !removable.has(r.id)) return true;
    leftOut.push(r);
    return false;
  });

  const totals = totalsOf(counted);
  const categories = groupBy(counted, (r) => r.category ?? NO_CATEGORY).sort(
    (a, b) => categoryRank(a.name) - categoryRank(b.name) || a.name.localeCompare(b.name),
  );
  const accounts = groupBy(counted, (r) => r.account ?? NO_ACCOUNT).sort(
    (a, b) =>
      Number(a.name === NO_ACCOUNT) - Number(b.name === NO_ACCOUNT) ||
      b.total - a.total ||
      a.name.localeCompare(b.name),
  );
  const cameIn = rows.filter((r) => cameInDuring(r, period));
  const report: Report = {
    period,
    counted,
    totals,
    categories,
    accounts,
    continuing,
    otherStatus,
    candidates,
    duplicates,
    leftOut,
    received: {
      counted: totalsOf(cameIn.filter((r): r is ReportRow & { column: Column } => !!r.column)),
      other: cameIn.filter((r) => !r.column).length,
    },
    checks: [],
  };
  report.checks = check(report, add, today);
  return report;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function check(r: Report, add: Set<string>, today: string): Check[] {
  const checks: Check[] = [];
  const warn = (name: string, rows: ReportRow[], message: string) => {
    if (rows.length) checks.push({ name, rows, message });
  };
  const undecided = r.candidates.filter((c) => !add.has(c.row.id)).map((c) => c.row);
  warn(
    "Dates",
    undecided,
    `${plural(undecided.length, "training has", "trainings have")} no usable dates and may belong here. Not counted.`,
  );
  const chosen = r.candidates.filter((c) => add.has(c.row.id)).map((c) => c.row);
  warn(
    "Dates",
    chosen,
    `${plural(chosen.length, "training", "trainings")} without usable dates counted by choice.`,
  );
  const left = new Set(r.leftOut.map((x) => x.id));
  const pairs = r.duplicates.filter((d) => !left.has(d.second.id));
  warn(
    "Duplicates",
    pairs.map((d) => d.second),
    `${plural(pairs.length, "training looks", "trainings look")} entered twice. Both rows are counted.`,
  );
  warn(
    "Duplicates",
    r.leftOut,
    `${plural(r.leftOut.length, "repeated row", "repeated rows")} left out by choice.`,
  );
  warn(
    "Began earlier",
    r.continuing,
    `${plural(r.continuing.length, "training", "trainings")} began earlier and still ran in this period. Counted where they began, not here.`,
  );
  const words = [...new Set(r.otherStatus.map((x) => x.status ?? "blank"))].join(", ");
  warn(
    "Status",
    r.otherStatus,
    `${plural(r.otherStatus.length, "training has a status", "trainings have a status")} the report does not count: ${words}.`,
  );
  const late = r.counted.filter((x) => x.status && x.end && x.end < today && isOpen(x) && !x.ranOn);
  warn(
    "Status",
    late,
    `${plural(late.length, "training has", "trainings have")} ended but ${late.length === 1 ? "is" : "are"} still marked open.`,
  );
  const early = r.counted.filter(
    (x) => x.dateQuality === "exact" && x.end! > today && (x.ranOn || x.column === "completed"),
  );
  warn(
    "Status",
    early,
    `${plural(early.length, "training is", "trainings are")} marked completed before the end date.`,
  );
  const nameless = r.counted.filter((x) => !x.account && /^20\d\d$/.test(x.sheet ?? ""));
  warn(
    "Accounts",
    nameless,
    `${plural(nameless.length, "training has", "trainings have")} no account.`,
  );
  const uncategorised = r.counted.filter((x) => !x.category);
  warn(
    "Categories",
    uncategorised,
    `${plural(uncategorised.length, "training has", "trainings have")} no category.`,
  );
  for (const message of reconcile(r)) checks.push({ name: "Totals", message, rows: [] });
  return checks;
}
const isOpen = (r: CountedRow) => r.column !== "completed" && r.column !== "cancelled";

/** Headline, categories, accounts and detail rows must agree. An empty list means they do. */
export function reconcile(r: Pick<Report, "totals" | "categories" | "accounts" | "counted">) {
  const problems: string[] = [];
  const parts = COLUMN_KEYS.reduce((n, c) => n + r.totals[c], 0);
  if (parts !== r.totals.total || r.counted.length !== r.totals.total)
    problems.push(
      `The headline is ${r.totals.total}, the statuses add up to ${parts} and there are ${r.counted.length} records.`,
    );
  for (const [name, groups] of [
    ["categories", r.categories],
    ["accounts", r.accounts],
  ] as const)
    for (const key of ["total", ...COLUMN_KEYS] as const) {
      const sum = groups.reduce((n, g) => n + g[key], 0);
      if (sum !== r.totals[key])
        problems.push(
          `The ${name} add up to ${sum} for ${key === "total" ? "the total" : COLUMNS[key]}, but the headline is ${r.totals[key]}.`,
        );
    }
  return problems;
}

/** "AWS Kiro - Batch 4" belongs with "AWS Kiro - Batch 5". The label says how many there are. */
export function courseGroups<T extends { title: string; column: Column }>(rows: T[]) {
  const base = (t: string) =>
    t
      .replace(/[\s–-]*\bbatch\s*[-#]?\s*\d+\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim() || t.trim();
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = `${base(r.title).toLowerCase()}|${r.column}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((list) => ({
    label: list.length > 1 ? `${base(list[0].title)} – ${list.length} Batches` : list[0].title,
    column: list[0].column,
    count: list.length,
  }));
}

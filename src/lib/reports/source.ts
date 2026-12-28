import { WORKBOOK_NAMES, type WorkbookKind } from "../workbook-names";
import { buildReport, monthPeriod, REPORT_FIELDS, type ReportRow } from "./figures";
import { markRepeats, pairKey, unclearPairs } from "./repeats";

export type ReportSource = {
  kind: WorkbookKind;
  name: string;
  leftOutSheets: string[];
  version: { no: number; file: string; uploadedAt: string } | null;
  /** Trainings that are gone from the newest file. */
  gone: number;
};

/** What the server sends. See reportData() in the Worker. */
export type ReportPayload = {
  stamp: string;
  source: Omit<ReportSource, "name"> | null;
  rows: unknown[][];
  /** Answers about pairs of rows, by pairKey. True means one training. */
  checks: Record<string, boolean>;
  years: number[];
};
export type ReportData = {
  stamp: string;
  source: ReportSource;
  rows: ReportRow[];
  years: number[];
  /** Pairs nobody has answered yet. */
  open: [string, string][];
};

/**
 * Every record of the reporting source that is still in its newest file, with repeated rows marked.
 * The dashboard, the page above the downloads, Excel and PowerPoint all start from these rows.
 */
export function readReportData({ stamp, source, rows, checks, years }: ReportPayload): ReportData {
  const read = rows.map(
    (r) => Object.fromEntries(REPORT_FIELDS.map((f, i) => [f, r[i]])) as ReportRow,
  );
  const marked = markRepeats(read, (a, b) => checks[pairKey(a, b)] === true);
  return {
    stamp,
    source: { ...source!, name: WORKBOOK_NAMES[source!.kind] },
    rows: marked,
    years: [...years].sort((a, b) => b - a),
    open: unclearPairs(marked).flatMap(([a, b]): [string, string][] =>
      pairKey(a, b) in checks ? [] : [[a.id, b.id]],
    ),
  };
}

export const monthlyComparison = (rows: ReportRow[], year: number) =>
  Array.from({ length: 12 }, (_, i) => {
    const { totals, period } = buildReport(rows, monthPeriod(year, i + 1));
    return { name: period.short.slice(0, 3), ...totals };
  });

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
export const readParticipation = (
  rows: (Omit<Participation, "name"> & { month: number | null })[],
  year: number,
): Participation[] =>
  rows
    .filter((r) => r.trainings > 0)
    .map(({ month, ...r }) => ({
      ...r,
      name: month === null ? "Year" : monthPeriod(year, month).short.slice(0, 3),
    }));

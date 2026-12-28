import { reportDeck, type Logos } from "./deck";
import { reportExcel, type ReportFacts } from "./excel";
import { buildReport, type Period } from "./figures";
import { monthlyComparison, type Participation, type ReportData } from "./source";

export const FORMATS = { excel: "Excel", powerpoint: "PowerPoint" } as const;
export type Format = keyof typeof FORMATS;

/** Named like the team's own files: CTaDel_External_Trainings_Oct26. */
export const fileName = (p: Period, format: Format) =>
  `CTaDel_External_Trainings_${p.month ? `${p.short.slice(0, 3)}${p.year % 100}` : p.year}.${format === "excel" ? "xlsx" : "pptx"}`;

/** Builds one file from the current records. The file is handed over and never kept. */
export async function makeReport(
  { rows, source }: Pick<ReportData, "rows" | "source">,
  period: Period,
  format: Format,
  today: string,
  extra: { participation?: Participation[]; logos: (accounts: string[]) => Promise<Logos> },
) {
  const report = buildReport(rows, period, today);
  const annual = period.type === "annual";
  const facts: ReportFacts = {
    report,
    source,
    gone: source.gone,
    ...(annual && {
      months: monthlyComparison(rows, period.year),
      participation: extra.participation,
    }),
  };
  const accounts = report.counted.flatMap((r) => (r.account ? [r.account] : []));
  const data =
    format === "excel"
      ? reportExcel(facts)
      : await reportDeck(facts, annual ? new Map() : await extra.logos([...new Set(accounts)]));
  return { name: fileName(period, format), data };
}

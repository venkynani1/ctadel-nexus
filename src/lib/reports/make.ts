import "server-only";
import type { Tx } from "../db";
import { reportDeck } from "./deck";
import { reportExcel, type ReportFacts } from "./excel";
import { buildReport, type Period } from "./figures";
import { accountLogos } from "./logos";
import { goneFromFile, monthlyComparison, participation, reportRows, reportSource } from "./source";

export const FORMATS = { excel: "Excel", powerpoint: "PowerPoint" } as const;
export type Format = keyof typeof FORMATS;

/** Named like the team's own files: CTaDel_External_Trainings_Oct26. */
const fileName = (p: Period, format: Format) =>
  `CTaDel_External_Trainings_${p.month ? `${p.short.slice(0, 3)}${p.year % 100}` : p.year}.${format === "excel" ? "xlsx" : "pptx"}`;

/** Builds one file from the current records. The file is handed over and never kept. */
export async function makeReport(tx: Tx, period: Period, format: Format, today: string) {
  const source = await reportSource(tx);
  const rows = await reportRows(tx, source);
  const report = buildReport(rows, period, today);
  const annual = period.type === "annual";
  const facts: ReportFacts = {
    report,
    source,
    gone: await goneFromFile(tx, source.kind),
    ...(annual && {
      months: monthlyComparison(rows, period.year),
      participation: await participation(tx, period.year),
    }),
  };
  const accounts = report.counted.flatMap((r) => (r.account ? [r.account] : []));
  const data =
    format === "excel"
      ? reportExcel(facts)
      : await reportDeck(
          facts,
          annual ? new Map() : await accountLogos(tx, [...new Set(accounts)]),
        );
  return { name: fileName(period, format), data };
}

import "server-only";
import type { Tx } from "../db";
import { sha256, storeDocument } from "../documents/store";
import { reportDeck } from "./deck";
import { reportExcel, type ReportFacts } from "./excel";
import { buildReport, type Choices, type Period } from "./figures";
import { accountLogos } from "./logos";
import {
  goneFromFile,
  lastChoices,
  monthlyComparison,
  participation,
  reportRows,
  reportSource,
} from "./source";

export const FORMATS = { excel: "Excel", powerpoint: "PowerPoint" } as const;
export type Format = keyof typeof FORMATS;

/** Named like the team's own files: CTaDel_External_Trainings_Oct26. */
const fileName = (p: Period, format: Format) =>
  `CTaDel_External_Trainings_${p.month ? `${p.short.slice(0, 3)}${p.year % 100}` : p.year}.${format === "excel" ? "xlsx" : "pptx"}`;

/** Builds one file from the current records and keeps it with the figures it was made from. */
export async function makeReport(
  tx: Tx,
  userId: string,
  period: Period,
  format: Format,
  choices: Choices,
  today: string,
) {
  const source = await reportSource(tx);
  const rows = await reportRows(tx, source);
  const report = buildReport(rows, period, choices, today);
  const annual = period.type === "annual";
  const facts: ReportFacts = {
    report,
    source,
    gone: await goneFromFile(tx, source.kind),
    ...(annual && {
      months: monthlyComparison(rows, period.year, await lastChoices(tx, period.year)),
      participation: await participation(tx, period.year),
    }),
  };
  const data =
    format === "excel"
      ? reportExcel(facts)
      : await reportDeck(
          facts,
          annual
            ? new Map()
            : await accountLogos(tx, [
                ...new Set(report.counted.flatMap((r) => (r.account ? [r.account] : []))),
              ]),
          choices.note,
        );

  // Only choices that had an effect are kept, so an old tick cannot surprise a later report.
  const kept: Choices = {
    add: report.candidates.filter((c) => choices.add.includes(c.row.id)).map((c) => c.row.id),
    leaveOut: report.leftOut.map((r) => r.id),
    note: choices.note,
  };
  const fingerprint = sha256(
    Buffer.from(
      JSON.stringify([kept, source.version?.no, report.counted, facts.months, facts.participation]),
    ),
  );
  let [run] = await tx`
    select id from report_runs where report_type = ${period.type} and year = ${period.year}
      and month is not distinct from ${period.month} and status = 'ready'
      and fingerprint = ${fingerprint} order by created_at desc limit 1`;
  if (!run) {
    [run] = await tx`insert into report_runs ${tx({
      report_type: period.type,
      year: period.year,
      month: period.month,
      status: "ready",
      choices: tx.json(kept),
      fingerprint,
      created_by: userId,
    })} returning id`;
    await tx`insert into report_snapshots ${tx({
      report_run_id: run.id,
      totals: tx.json(report.totals),
      rows: tx.json(report.counted as never),
    })}`;
    if (report.checks.length)
      await tx`insert into report_discrepancies ${tx(
        report.checks.map((c) => ({
          report_run_id: run.id,
          check_name: c.name,
          message: c.message,
          details: tx.json({ rows: c.rows.map((r) => ({ sheet: r.sheet, row: r.row })) }),
        })),
      )}`;
  }
  const name = fileName(period, format);
  const id = await storeDocument(
    tx,
    { name, data },
    { kind: `${period.type}_${format}`, report_run_id: run.id, created_by: userId },
  );
  return { id, name };
}

"use client";

import { useState, useTransition } from "react";
import { generateReport, type Made } from "@/app/(app)/training-reports/actions";
import { dateRange } from "@/lib/dates";
import {
  buildReport,
  COLUMNS,
  type Choices,
  type Period,
  type ReportRow,
} from "@/lib/reports/figures";
import { Button, buttonVariants } from "./ui/button";
import { Card, CardTitle } from "./ui/card";
import { Message, TextAreaField, useHydrated } from "./ui/form";

const place = (r: ReportRow) =>
  [r.sheet && `sheet ${r.sheet}`, r.row && `row ${r.row}`].filter(Boolean).join(", ");
const about = (r: ReportRow) =>
  [r.account, r.category, r.status, place(r)].filter(Boolean).join(" · ");
const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

const FORMATS = [
  ["excel", "Excel"],
  ["powerpoint", "PowerPoint"],
] as const;
type Format = (typeof FORMATS)[number][0];

/** The figures a report will show. They follow every choice, by the same rules as the files. */
export function ReportReview({
  rows,
  period,
  initial,
  hasEarlier,
  today,
  mayCreate,
  mayDownload,
}: {
  rows: ReportRow[];
  period: Period;
  initial: Choices;
  hasEarlier: boolean;
  today: string;
  mayCreate: boolean;
  mayDownload: boolean;
}) {
  const [choices, setChoices] = useState(initial);
  const [made, setMade] = useState<Partial<Record<Format, Made>>>({});
  const [busy, setBusy] = useState<Format | null>(null);
  const [, start] = useTransition();
  const ready = useHydrated();
  const report = buildReport(rows, period, choices, today);
  const { totals } = report;
  const change = (next: Partial<Choices>) => {
    setChoices({ ...choices, ...next });
    setMade({}); // The files made before no longer match what is on the page.
  };
  const generate = (format: Format) => {
    setBusy(format);
    start(async () => {
      const result = await generateReport({
        format,
        year: period.year,
        month: period.month,
        choices,
      }).catch(() => ({
        error: "The report could not be made. Check your connection and try again.",
      }));
      setMade((m) => ({ ...m, [format]: result }));
      setBusy(null);
    });
  };
  const headline = [
    ["Total requirements", totals.total],
    ["Completed", totals.completed],
    ["On Going / Scheduled", totals.ongoing + totals.scheduled],
    ["WIP", totals.wip],
    ["Cancelled", totals.cancelled],
  ] as const;

  return (
    <fieldset disabled={!ready || busy !== null} className="min-w-0 space-y-5">
      <dl
        aria-live="polite"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5"
      >
        {headline.map(([label, value]) => (
          <div
            key={label}
            className="flex flex-col-reverse justify-end bg-white px-5 py-4 first:col-span-2 lg:first:col-span-1"
          >
            <dt className="text-muted">{label}</dt>
            <dd className="text-3xl font-bold text-navy-800">{value}</dd>
          </div>
        ))}
      </dl>

      {report.checks.length > 0 && (
        <Card className="border-warn/40">
          <CardTitle>Check before you generate</CardTitle>
          <p className="mb-3 text-muted">
            You can still make the report. These notes are also in the Excel file.
          </p>
          <ul className="divide-y divide-line">
            {report.checks.map((c) => (
              <li key={c.message} className="py-2">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-bold">{c.name}:</span> {c.message}
                  </summary>
                  <ul className="mt-2 max-h-72 list-disc space-y-1 overflow-y-auto pl-8">
                    {c.rows.map((r) => (
                      <li key={r.id}>
                        {r.title} <span className="text-sm text-muted">{about(r)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {report.candidates.length > 0 && (
        <Card>
          <CardTitle>Trainings without usable dates</CardTitle>
          <p className="mb-3 text-muted">
            Tick a training only if it belongs in this report. Its dates are not changed.
          </p>
          <ul className="max-h-96 space-y-2 overflow-y-auto">
            {report.candidates.map(({ row, reason }) => (
              <li key={row.id}>
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 size-5 shrink-0"
                    checked={choices.add.includes(row.id)}
                    onChange={() => change({ add: toggle(choices.add, row.id) })}
                  />
                  <span>
                    {row.title}
                    <span className="block text-sm text-muted">
                      {reason}. {about(row)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {report.duplicates.length > 0 && (
        <Card>
          <CardTitle>Possibly entered twice</CardTitle>
          <p className="mb-3 text-muted">
            Both rows count unless you tick a pair. A tick leaves out the second row.
          </p>
          <ul className="space-y-2">
            {report.duplicates.map(({ first, second }) => (
              <li key={first.id + second.id}>
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1 size-5 shrink-0"
                    checked={choices.leaveOut.includes(second.id)}
                    onChange={() => change({ leaveOut: toggle(choices.leaveOut, second.id) })}
                  />
                  <span>
                    {first.title}, {dateRange(first.start, first.end)}
                    <span className="block text-sm text-muted">First: {about(first)}</span>
                    <span className="block text-sm text-muted">
                      Second: {second.title}, {dateRange(second.start, second.end)}, {about(second)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="min-w-0">
        <CardTitle className="mb-3">By category</CardTitle>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-xl text-left">
            <thead>
              <tr>
                {["Category", "Total", ...Object.values(COLUMNS)].map((h) => (
                  <th key={h} className="pr-4 pb-2">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.categories.map((g) => (
                <tr key={g.name} className="border-t border-line">
                  <th scope="row" className="py-2 pr-4">
                    {g.name}
                  </th>
                  {[g.total, g.completed, g.ongoing, g.scheduled, g.wip, g.cancelled].map(
                    (n, i) => (
                      <td key={i} className="py-2 pr-4 tabular-nums">
                        {n}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {mayCreate && (
        <Card className="space-y-4">
          <CardTitle>Make the files</CardTitle>
          <TextAreaField
            label="Note on the overview slide (optional)"
            hint="For example, why trainings were cancelled. Leave it blank for no note."
            rows={2}
            maxLength={200}
            value={choices.note}
            onChange={(e) => change({ note: e.target.value.replace(/\s*\n\s*/g, " ") })}
          />
          {hasEarlier && (
            <p className="text-sm text-muted">
              The ticks and the note start as they were in the last report for {period.label}.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {FORMATS.map(([format, name]) => (
              <Button key={format} type="button" onClick={() => generate(format)}>
                {busy === format ? `Making the ${name} file…` : `Generate ${name}`}
              </Button>
            ))}
          </div>
          {FORMATS.map(([format, name]) => {
            const result = made[format];
            if (!result) return null;
            if ("error" in result) return <Message key={format} state={result} />;
            return (
              <div key={format} className="flex flex-wrap items-center gap-3">
                <Message state={{ success: `${name} is ready.` }} />
                {mayDownload ? (
                  <a
                    href={`/documents/${result.id}`}
                    className={buttonVariants({ variant: "outline" })}
                  >
                    Download {name}
                  </a>
                ) : (
                  <span className="text-muted">You do not have permission to download it.</span>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </fieldset>
  );
}

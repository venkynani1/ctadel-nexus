import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import { get, post, refresh, safely, type Answer } from "@/client/api";
import { readReportComments } from "@/client/files";
import {
  compareWithSaved,
  sameTitle,
  type CommentReport,
  type ReportComment,
} from "@/lib/comment-report-check";
import { dateRange } from "@/lib/dates";
import type { FeedbackFields } from "@/lib/feedback";
import { formatDateTime } from "@/lib/utils";
import { Button } from "./ui/button";

export type Batch = FeedbackFields & { id: string; account: string | null };
type Place = Pick<Batch, "course_title" | "account" | "start_date" | "end_date">;
type Campaign = {
  linked: (Place & { id: string }) | null;
  saved: { id: string; text: string }[];
  same_title: number;
};
type Preview = ReturnType<typeof compareWithSaved> & {
  report: CommentReport;
  /** The campaign is linked to this batch already, so nobody has to confirm it again. */
  linked: boolean;
  sameTitle: number;
};
type Counts = { added: number; already: number; conflicting: number };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const placeOf = (b: Place) =>
  [
    b.course_title,
    b.account ?? "No account",
    dateRange(b.start_date, b.end_date) || "No dates",
  ].join(" · ");

/** Adds comments from the feedback automation's report to one batch. Nothing is saved before the
 * person confirms, and only the chosen comments are sent. */
export function UploadComments({ batch }: { batch: Batch | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function open(file: File, batch: Batch) {
    setError(null);
    setDone(null);
    setReading(true);
    const failed = await safely(async () => {
      const report = await readReportComments(file);
      if (!sameTitle(report.training, batch.course_title))
        return {
          error: `This report is for "${report.training}", not for "${batch.course_title}". No comments were added.`,
        };
      const { linked, saved, same_title } = await get<Campaign>("page/feedback-campaign", {
        id: batch.id,
        campaign: report.campaign,
      });
      if (linked && linked.id !== batch.id)
        return {
          error: `Campaign ${report.campaign} is already linked to another batch: ${placeOf(linked)}. No comments were added.`,
        };
      setPreview({
        ...compareWithSaved(report, saved),
        report,
        linked: Boolean(linked),
        sameTitle: same_title,
      });
    });
    setReading(false);
    if (failed?.error) setError(failed.error);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          variant="outline"
          disabled={!batch || reading}
          aria-describedby="upload-comments-for"
          onClick={() => input.current?.click()}
        >
          {reading ? "Reading the report…" : "Upload Comments"}
        </Button>
        <p id="upload-comments-for" className="min-w-0 text-sm break-words text-muted">
          {batch
            ? `For ${placeOf(batch)}`
            : "Choose a training from the Training Feedback list to upload its comments."}
        </p>
      </div>
      {batch && (
        <input
          ref={input}
          type="file"
          accept=".xlsx"
          aria-label="Feedback report"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // The same file can be chosen again.
            e.target.value = "";
            if (file) void open(file, batch);
          }}
        />
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 break-words text-bad">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-good">
          {done}
        </p>
      )}
      {batch && preview && (
        <Review
          batch={batch}
          preview={preview}
          close={(message) => {
            setPreview(null);
            setDone(message ?? null);
          }}
        />
      )}
    </div>
  );
}

function Review({
  batch,
  preview,
  close,
}: {
  batch: Batch;
  preview: Preview;
  close: (done?: string) => void;
}) {
  const { report, fresh, already, changed, linked } = preview;
  const [chosen, setChosen] = useState(() => new Set(fresh.map((c) => c.id)));
  const [confirmed, setConfirmed] = useState(linked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const of = (kind: string) => report.skipped.filter((s) => s.kind === kind).length;
  const totals: [string, number][] = [
    ["New", fresh.length],
    ["Already imported", already.length],
    ["Blank", of("blank")],
    ["Excluded", of("excluded")],
    ["Conflicting", of("conflicting") + changed.length],
  ];
  const left = [
    ...report.skipped,
    ...already.map((c) => ({ row: c.row, why: "Already imported.", text: c.text })),
  ].sort((a, b) => a.row - b.row);

  async function add() {
    setBusy(true);
    setError(null);
    const rows = fresh.filter((c) => chosen.has(c.id));
    const failed = await safely(async () => {
      const answer = await post<Answer & { counts: Counts }>(
        "do/import-comments",
        new URLSearchParams({
          id: batch.id,
          campaign: report.campaign,
          training: report.training,
          confirmed: String(confirmed),
          rows: JSON.stringify(rows.map(({ id, at, text }) => ({ id, at, body: text }))),
        }),
      );
      if (answer.error) return { error: `${answer.error} No comments were added.` };
      const { added, already, conflicting } = answer.counts;
      refresh();
      close(
        [
          `${count(added, "comment")} added.`,
          already && `${already} already there.`,
          conflicting && `${conflicting} not added, because the saved text is different.`,
          fresh.length > rows.length && `${fresh.length - rows.length} not selected.`,
        ]
          .filter(Boolean)
          .join(" "),
      );
    });
    setBusy(false);
    if (failed?.error) setError(failed.error);
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-navy-950/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[92dvh] w-[min(46rem,calc(100vw-1.5rem))] -translate-1/2 flex-col rounded-xl bg-white"
        >
          <Dialog.Title className="border-b border-line px-5 py-4 text-xl font-bold text-navy-800">
            Review comments
          </Dialog.Title>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Facts
                title="In the file"
                facts={[
                  ["Training name", report.training],
                  ["Campaign ID", report.campaign],
                  ["Report date", formatDateTime(report.generatedAt)],
                ]}
              />
              <Facts
                title="Selected batch"
                facts={[
                  ["Batch", batch.course_title],
                  ["Account", batch.account ?? "Not provided"],
                  ["Dates", dateRange(batch.start_date, batch.end_date) || "Not provided"],
                ]}
              />
            </div>
            {linked ? (
              <p className="rounded-lg bg-tint-50 px-3 py-2">
                This campaign is already linked to this batch.
              </p>
            ) : (
              <label className="flex cursor-pointer gap-3 rounded-lg bg-warn-tint px-3 py-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4.5 shrink-0"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  <span className="font-bold">
                    This report belongs to the batch with these dates and this account.
                  </span>{" "}
                  {preview.sameTitle > 0 &&
                    `${count(preview.sameTitle, "other batch has", "other batches have")} the same title. `}
                  The campaign stays linked to this batch once comments are added.
                </span>
              </label>
            )}
            <dl className="flex flex-wrap gap-x-6 gap-y-2">
              {totals.map(([label, n]) => (
                <div key={label} className="flex items-baseline gap-1.5">
                  <dd className="text-lg font-bold text-navy-800">{n}</dd>
                  <dt className="text-muted">{label}</dt>
                </div>
              ))}
            </dl>
            {fresh.length ? (
              <Choices fresh={fresh} chosen={chosen} setChosen={setChosen} />
            ) : (
              <p role="status" className="rounded-lg bg-tint-50 px-3 py-3">
                {nothingNew(already.length, changed.length, report)}
              </p>
            )}
            {changed.length > 0 && (
              <section>
                <h3 className="font-bold text-navy-800">Changed since they were imported</h3>
                <p className="text-muted">The saved comments stay as they are.</p>
                <ul className="mt-2 space-y-3">
                  {changed.map((c) => (
                    <li key={c.id} className="rounded-lg border border-line p-3">
                      <p className="text-sm text-muted">Row {c.row}, saved</p>
                      <Words>{c.before}</Words>
                      <p className="mt-2 text-sm text-muted">In this file</p>
                      <Words>{c.text}</Words>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {left.length > 0 && (
              <details>
                <summary className="cursor-pointer font-bold text-blue-600">
                  Show {count(left.length, "skipped row")}
                </summary>
                <ul className="mt-2 divide-y divide-line">
                  {left.map((s, i) => (
                    <li key={i} className="py-2">
                      <span className="font-bold">Row {s.row}.</span> {s.why}
                      {"text" in s && <Words className="text-muted">{s.text}</Words>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <div className="space-y-3 border-t border-line px-5 py-4">
            {error && (
              <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => close()}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={busy || !confirmed || chosen.size === 0}
                onClick={() => void add()}
              >
                {busy ? "Adding…" : `Add selected comments (${chosen.size})`}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function nothingNew(already: number, changed: number, report: CommentReport) {
  if (already && !changed) return "Nothing new. Every comment in this report is already imported.";
  if (already || changed)
    return "Nothing new. The other comments are already imported or need a check in the file.";
  return report.skipped.length
    ? "This report has no valid comments to add. The skipped rows say why."
    : "This report has no responses yet.";
}

function Choices({
  fresh,
  chosen,
  setChosen,
}: {
  fresh: ReportComment[];
  chosen: Set<string>;
  setChosen: (chosen: Set<string>) => void;
}) {
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-navy-800">New comments</h3>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setChosen(new Set(fresh.map((c) => c.id)))}
          >
            Select all
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setChosen(new Set())}>
            Clear selection
          </Button>
        </div>
      </div>
      <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
        {fresh.map((c) => (
          <li key={c.id}>
            <label className="flex cursor-pointer gap-3 p-3 hover:bg-tint-50">
              <input
                type="checkbox"
                className="mt-1 size-4.5 shrink-0"
                checked={chosen.has(c.id)}
                onChange={(e) => {
                  const next = new Set(chosen);
                  if (e.target.checked) next.add(c.id);
                  else next.delete(c.id);
                  setChosen(next);
                }}
              />
              <Words>{c.text}</Words>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A comment as plain text, with its own line breaks. */
export function Words({ children, className = "" }: { children: string; className?: string }) {
  return (
    <span className={`block min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap ${className}`}>
      {children}
    </span>
  );
}

function Facts({ title, facts }: { title: string; facts: [string, string][] }) {
  return (
    <section className="min-w-0">
      <h3 className="font-bold text-navy-800">{title}</h3>
      <dl className="mt-1 space-y-1">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

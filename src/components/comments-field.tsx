import { useState, useTransition } from "react";
import { post, safely, settle, type Answer } from "@/client/api";
import type { ImportedComment } from "@/lib/feedback";
import { Button } from "./ui/button";
import { TextAreaField } from "./ui/form";
import { UploadComments, Words, type Batch } from "./upload-comments";

/** The report's comments: typed ones, and those uploaded from the feedback automation's report. */
export function CommentsField({
  aiReady,
  batch,
  imported,
  saved,
  save,
}: {
  aiReady: boolean;
  /** Null for a training that is not in the workbook. Its comments are not kept. */
  batch: Batch | null;
  imported: ImportedComment[];
  saved: string;
  save: (comments: string) => Promise<void>;
}) {
  const [value, setValue] = useState(saved);
  const [original, setOriginal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [saving, startSaving] = useTransition();
  return (
    <div className="space-y-3">
      <TextAreaField
        label="Participants' comments"
        name="comments"
        rows={8}
        value={value}
        readOnly={busy}
        onChange={(e) => setValue(e.target.value)}
        hint="Paste what the participants wrote, one comment on each line. The report shows it word for word."
      />
      {error && (
        <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
          {error}
        </p>
      )}
      {original !== null && !busy && (
        <p role="status" className="rounded-lg bg-warn-tint px-3 py-2 text-warn">
          Compare these with the originals before you download the report.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {batch && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || saving || value === saved}
            onClick={() =>
              startSaving(async () => {
                setError(null);
                const failed = await safely(async () => void (await save(value)));
                if (failed?.error) setError(failed.error);
              })
            }
          >
            {saving ? "Saving…" : "Save typed comments"}
          </Button>
        )}
        {aiReady && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || !value.trim()}
            onClick={() =>
              start(async () => {
                setError(null);
                const result = await safely(async () => {
                  const answer = await post<Answer>(
                    "do/tidy-comments",
                    new URLSearchParams({ text: value }),
                  );
                  if (answer.error) return { error: answer.error };
                  setOriginal(value);
                  setValue(answer.comments as string);
                });
                if (result?.error) setError(result.error);
              })
            }
          >
            {busy ? "Fixing…" : "Fix spelling with AI"}
          </Button>
        )}
        {original !== null && !busy && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setValue(original);
              setOriginal(null);
            }}
          >
            Bring back the original text
          </Button>
        )}
        {batch && value !== saved && (
          <span className="text-sm text-muted">Not saved yet. A download saves them too.</span>
        )}
      </div>
      <UploadComments batch={batch} />
      {imported.length > 0 && <Imported comments={imported} />}
    </div>
  );
}

function Imported({ comments }: { comments: ImportedComment[] }) {
  const [error, setError] = useState<string | null>(null);
  const shown = comments.filter((c) => c.in_report).length;
  return (
    <section aria-labelledby="imported-comments">
      <h3 id="imported-comments" className="font-bold text-navy-800">
        Imported comments
      </h3>
      <p className="text-sm text-muted">
        {shown} of {comments.length} go in the report, after the typed ones.
      </p>
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-bad-tint px-3 py-2 text-bad">
          {error}
        </p>
      )}
      <ul className="mt-2 max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {comments.map((c) => (
          <li key={c.id} className="flex items-start gap-3 p-3">
            <Words className={c.in_report ? "" : "text-muted line-through"}>{c.body}</Words>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                const state = await safely(async () =>
                  settle(
                    await post<Answer>(
                      "do/show-comment",
                      new URLSearchParams({ id: c.id, shown: String(!c.in_report) }),
                    ),
                  ),
                );
                setError(state?.error ?? null);
              }}
            >
              {c.in_report ? "Leave out" : "Put back"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

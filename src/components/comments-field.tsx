import { useState, useTransition } from "react";
import { post, safely, type Answer } from "@/client/api";
import { Button } from "./ui/button";
import { TextAreaField } from "./ui/form";

export function CommentsField({ aiReady }: { aiReady: boolean }) {
  const [value, setValue] = useState("");
  const [original, setOriginal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2">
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
      {aiReady && (
        <div className="flex flex-wrap gap-2">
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
        </div>
      )}
    </div>
  );
}

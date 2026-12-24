"use client";

import { useState, useTransition } from "react";
import { tidyComments } from "@/app/(app)/training-feedback/actions";
import { Button } from "./ui/button";
import { TextAreaField } from "./ui/form";

export function CommentsField({ aiReady, initial = "" }: { aiReady: boolean; initial?: string }) {
  const [value, setValue] = useState(initial);
  const [original, setOriginal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2">
      <TextAreaField
        label="Participant comments"
        name="comments"
        rows={8}
        value={value}
        readOnly={busy}
        onChange={(e) => setValue(e.target.value)}
        hint={
          aiReady
            ? "One comment on each line. You can paste Microsoft Forms responses and let AI tidy them. They are sent to your AI provider."
            : "One comment on each line. You can paste them from Microsoft Forms."
        }
      />
      {error && (
        <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
          {error}
        </p>
      )}
      {original !== null && !busy && (
        <p role="status" className="rounded-lg bg-warn-tint px-3 py-2 text-warn">
          Compare these with the originals before you generate the report.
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
                const result = await tidyComments(value);
                if ("error" in result) return setError(result.error);
                setOriginal(value);
                setValue(result.comments);
              })
            }
          >
            {busy ? "Tidying…" : "Tidy with AI"}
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

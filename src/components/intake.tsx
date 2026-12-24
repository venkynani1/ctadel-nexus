"use client";

import { startTransition, useActionState, useState } from "react";
import { createRequirement, readRequirement } from "@/app/(app)/vendor-enquiry/actions";
import { BLANK, type RequirementValues } from "@/lib/requirement";
import { cn, FILE_TOO_LARGE, MAX_FILE_BYTES } from "@/lib/utils";
import { RequirementFields } from "./requirement-fields";
import { Button } from "./ui/button";
import { Card, CardTitle } from "./ui/card";
import { ActionForm, TextAreaField } from "./ui/form";
import { inputClass } from "./ui/form-styles";

type Method = "paste" | "upload" | "manual";
const METHODS: [Method, string][] = [
  ["paste", "Paste text"],
  ["upload", "Upload a file or screenshot"],
  ["manual", "Type it in"],
];

export function Intake({
  accounts,
  accept,
  aiReady,
}: {
  accounts: string[];
  accept: string;
  aiReady: boolean;
}) {
  const [method, setMethod] = useState<Method>(aiReady ? "paste" : "manual");
  const [skipped, setSkipped] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);
  const [large, setLarge] = useState(false);
  const [state, read, reading] = useActionState(readRequirement, undefined);

  const result = !cleared && state && "values" in state ? state : null;
  const review: { values: RequirementValues; source: string; notes: string[] } | null = result
    ? { values: result.values, source: result.sourceText, notes: result.notes }
    : skipped !== null
      ? { values: BLANK, source: skipped, notes: [] }
      : method === "manual"
        ? { values: BLANK, source: "", notes: [] }
        : null;
  const fromSource = result !== null || skipped !== null;
  const error = large
    ? { error: FILE_TOO_LARGE, sourceText: "" }
    : !cleared && state && "error" in state
      ? state
      : null;

  if (review)
    return (
      <div className={cn("grid items-start gap-5", review.source && "xl:grid-cols-[1fr_26rem]")}>
        <Card>
          {!fromSource && <Methods method={method} choose={setMethod} />}
          <CardTitle>{result ? "Check what the AI found" : "Requirement details"}</CardTitle>
          <p className="mb-4 text-muted">
            {result
              ? "Correct anything that is wrong. Blank fields were not in the source. Mode is set to Virtual unless the source says otherwise."
              : "Only the course name is required. Leave anything you do not know blank."}
          </p>
          {review.notes.map((n) => (
            <p key={n} className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-warn">
              {n}
            </p>
          ))}
          <ActionForm
            action={createRequirement}
            submit="Confirm and choose vendors"
            pendingLabel="Saving…"
          >
            <input type="hidden" name="intake_source" value={method} />
            <RequirementFields values={review.values} accounts={accounts} />
          </ActionForm>
          {fromSource && (
            <Button
              variant="outline"
              className="mt-3"
              onClick={() => {
                setCleared(true);
                setSkipped(null);
              }}
            >
              Start again
            </Button>
          )}
        </Card>
        {review.source && (
          <Card className="xl:sticky xl:top-5">
            <CardTitle className="mb-3">Source</CardTitle>
            <pre className="max-h-[70vh] overflow-auto font-sans break-words whitespace-pre-wrap">
              {review.source}
            </pre>
          </Card>
        )}
      </div>
    );

  return (
    <Card className="max-w-3xl">
      <Methods method={method} choose={setMethod} />
      {!aiReady && (
        <p className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-warn">
          AI reading is not set up yet. A Super Admin can connect it under Administration, AI
          provider. Until then, type the details in.
        </p>
      )}
      <form
        key={method}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const file = data.get("file");
          const tooLarge = file instanceof File && file.size > MAX_FILE_BYTES;
          setLarge(tooLarge);
          if (tooLarge) return;
          setCleared(false);
          startTransition(() => read(data));
        }}
      >
        {method === "paste" ? (
          <TextAreaField
            label="Email or Excel contents"
            name="text"
            rows={12}
            required
            hint="Paste the requirement as it is. It is sent to the AI provider your Super Admin connected."
          />
        ) : (
          <label className="block">
            <span className="mb-1 block font-bold text-navy-800">File or screenshot</span>
            <input
              type="file"
              name="file"
              accept={accept}
              required
              className={cn(inputClass, "h-auto py-2")}
            />
            <span className="mt-1 block text-sm text-muted">
              PDF, Word, Excel, email (.eml or .msg), text, PNG, JPG or WebP, up to 4 MB. The
              contents are sent to the AI provider your Super Admin connected, and the file is not
              stored.
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
            {error.error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={reading || !aiReady}>
            {reading ? "Reading, up to a minute…" : "Read with AI"}
          </Button>
          {error && !reading && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setSkipped(error.sourceText ?? "")}
            >
              Continue without AI
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}

function Methods({ method, choose }: { method: Method; choose: (m: Method) => void }) {
  return (
    <div role="group" aria-label="How to add the requirement" className="mb-5 flex flex-wrap gap-1">
      {METHODS.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={method === key}
          onClick={() => choose(key)}
          className={cn(
            "cursor-pointer rounded-lg px-4 py-2 font-bold",
            method === key ? "bg-navy-800 text-white" : "text-navy-800 hover:bg-tint-100",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

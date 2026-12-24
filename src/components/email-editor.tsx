"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { inputClass } from "./ui/form-styles";

function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState("copied");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 2500);
      }}
    >
      {state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
      {state === "copied" ? "Copied" : state === "failed" ? "Select the text and copy it" : label}
    </Button>
  );
}

/** The drafted email, to change and copy into Outlook. It is written anew from the requirement. */
export function EmailEditor(draft: { subject: string; body: string }) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const row = "mb-1 flex flex-wrap items-center justify-between gap-2";
  return (
    <div className="space-y-4">
      <div>
        <div className={row}>
          <label htmlFor="email-subject" className="font-bold text-navy-800">
            Subject
          </label>
          <CopyButton value={subject} label="Copy subject" />
        </div>
        <input
          id="email-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <div className={row}>
          <label htmlFor="email-body" className="font-bold text-navy-800">
            Body
          </label>
          <CopyButton value={body} label="Copy body" />
        </div>
        <textarea
          id="email-body"
          rows={24}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={cn(inputClass, "h-auto py-2")}
        />
      </div>
    </div>
  );
}

"use client";

import { Check, Copy } from "lucide-react";
import { startTransition, useActionState, useState, useTransition } from "react";
import { saveEmail, setReplied, undoSent } from "@/app/(app)/vendor-enquiry/actions";
import type { FormState } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Message } from "./ui/form";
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

type Props = {
  enquiryId: string;
  recipientId: string | null;
  address: { label: "BCC" | "To"; value: string };
  subject: string;
  body: string;
  sentAt: string | null;
  editable: boolean;
};

export function EmailEditor({
  enquiryId,
  recipientId,
  address,
  editable,
  sentAt,
  ...saved
}: Props) {
  const [subject, setSubject] = useState(saved.subject);
  const [body, setBody] = useState(saved.body);
  const [state, run, pending] = useActionState(
    async (previous: FormState, data: FormData) =>
      data.get("step") === "undo"
        ? undoSent(enquiryId, recipientId)
        : saveEmail(enquiryId, recipientId, previous, data),
    undefined,
  );
  const act = (step: "save" | "send" | "undo") => {
    const data = new FormData();
    data.set("step", step);
    data.set("subject", subject);
    data.set("body", body);
    startTransition(() => run(data));
  };
  const locked = !editable || sentAt !== null;
  const dirty = subject !== saved.subject || body !== saved.body;
  const row = "flex flex-wrap items-center justify-between gap-2 mb-1";

  return (
    <div className="space-y-4">
      <div>
        <div className={row}>
          <span className="font-bold text-navy-800">{address.label}</span>
          <CopyButton value={address.value} label="Copy recipients" />
        </div>
        <p className="max-h-32 overflow-y-auto rounded-lg bg-tint-50 px-3 py-2 break-words">
          {address.value || "You need Vendor Database access to see addresses."}
        </p>
      </div>
      <div>
        <div className={row}>
          <label htmlFor={`subject-${recipientId}`} className="font-bold text-navy-800">
            Subject
          </label>
          <CopyButton value={subject} label="Copy subject" />
        </div>
        <input
          id={`subject-${recipientId}`}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          readOnly={locked}
          className={cn(inputClass, locked && "bg-tint-50")}
        />
      </div>
      <div>
        <div className={row}>
          <label htmlFor={`body-${recipientId}`} className="font-bold text-navy-800">
            Body
          </label>
          <CopyButton value={body} label="Copy body" />
        </div>
        <textarea
          id={`body-${recipientId}`}
          rows={18}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          readOnly={locked}
          className={cn(inputClass, "h-auto py-2", locked && "bg-tint-50")}
        />
      </div>
      <Message state={state} />
      {sentAt ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-muted">Marked as sent on {sentAt}.</p>
          {editable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => act("undo")}
            >
              Not sent after all
            </Button>
          )}
        </div>
      ) : (
        editable && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={pending} onClick={() => act("send")}>
              Mark as sent
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending || !dirty}
              onClick={() => act("save")}
            >
              Save changes
            </Button>
          </div>
        )
      )}
    </div>
  );
}

export function ReplyToggle({
  enquiryId,
  recipientId,
  vendor,
  replied,
  editable,
}: {
  enquiryId: string;
  recipientId: string;
  vendor: string;
  replied: boolean;
  editable: boolean;
}) {
  const [pending, start] = useTransition();
  return (
    <label className="inline-flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={replied}
        disabled={!editable || pending}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            await setReplied(enquiryId, recipientId, next);
          });
        }}
        className="size-5 accent-blue-600"
      />
      Vendor replied<span className="sr-only"> {vendor}</span>
    </label>
  );
}

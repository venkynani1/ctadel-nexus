"use client";

import { startTransition, useActionState, useId, useState } from "react";
import { cn, FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";
import { Button } from "./ui/button";
import { Message } from "./ui/form";
import { inputClass } from "./ui/form-styles";

/** One file, Excel unless told otherwise. Checks the size first, because hosting refuses a larger request without a reason. */
export function UploadForm({
  action,
  label,
  hint,
  submit,
  pendingLabel,
  accept = ".xlsx",
  children,
}: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  label: string;
  hint: string;
  submit: string;
  pendingLabel: string;
  accept?: string;
  /** Fields that go with the file. */
  children?: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const [large, setLarge] = useState(false);
  const hintId = useId();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const tooLarge = (data.get("file") as File).size > MAX_FILE_BYTES;
        setLarge(tooLarge);
        if (!tooLarge) startTransition(() => run(data));
      }}
    >
      {children}
      <label className="block">
        <span className="mb-1 block font-bold text-navy-800">{label}</span>
        <input
          type="file"
          name="file"
          accept={accept}
          required
          aria-describedby={hintId}
          className={cn(inputClass, "h-auto py-2")}
        />
      </label>
      <p id={hintId} className="text-sm text-muted">
        {hint}
      </p>
      <Message state={large ? { error: FILE_TOO_LARGE } : pending ? undefined : state} />
      <Button type="submit" disabled={pending}>
        {pending ? pendingLabel : submit}
      </Button>
    </form>
  );
}

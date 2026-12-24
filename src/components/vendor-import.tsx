"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import { importVendorFile, type ImportState } from "@/app/(app)/vendors/actions";
import type { ImportSummary } from "@/lib/vendors";
import { FILE_TOO_LARGE, MAX_FILE_BYTES } from "@/lib/utils";
import { Button } from "./ui/button";
import { inputClass } from "./ui/form-styles";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const isEmpty = (s: ImportSummary) =>
  !s.newVendors.length && !s.updatedVendors.length && !s.newContacts && !s.updatedContacts;

export function VendorImport() {
  const [state, run, pending] = useActionState(importVendorFile, undefined);
  // A result only counts for the file it was made from.
  const [stale, setStale] = useState(false);
  const [large, setLarge] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const submit = (step: "check" | "apply") => {
    const data = new FormData(form.current!);
    const tooLarge = (data.get("file") as File).size > MAX_FILE_BYTES;
    setLarge(tooLarge);
    if (tooLarge) return;
    data.set("step", step);
    setStale(false);
    startTransition(() => run(data));
  };
  const result: ImportState = large ? { error: FILE_TOO_LARGE } : stale ? undefined : state;

  return (
    <form
      ref={form}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit("check");
      }}
    >
      <label className="block">
        <span className="mb-1 block font-bold text-navy-800">Excel file</span>
        <input
          type="file"
          name="file"
          accept=".xlsx"
          required
          onChange={() => {
            setStale(true);
            setLarge(false);
          }}
          className={`${inputClass} h-auto py-2`}
        />
      </label>
      {result?.error && (
        <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
          {result.error}
        </p>
      )}
      {result?.problems && (
        <div role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
          <p className="font-bold">
            Fix these rows, then choose the file again. Nothing was imported.
          </p>
          <ul className="mt-1 max-h-64 list-disc overflow-y-auto pl-5">
            {result.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {result?.preview &&
        (isEmpty(result.preview) ? (
          <p role="status" className="rounded-lg bg-tint-100 px-3 py-2">
            Everything in this file is already on file.
          </p>
        ) : (
          <div role="status" className="rounded-lg bg-tint-100 px-4 py-3">
            <p className="font-bold">This import will make these changes:</p>
            <Summary s={result.preview} />
          </div>
        ))}
      {result?.done && (
        <div role="status" className="rounded-lg bg-good-tint px-4 py-3 text-good">
          <p className="font-bold">Import finished.</p>
          <Summary s={result.done} />
          <Link href="/vendors" className="underline">
            Open the vendor list
          </Link>
        </div>
      )}
      <div className="flex gap-2">
        {result?.preview && !isEmpty(result.preview) ? (
          <Button type="button" disabled={pending} onClick={() => submit("apply")}>
            {pending ? "Importing…" : "Import now"}
          </Button>
        ) : (
          !result?.done && (
            <Button type="submit" disabled={pending}>
              {pending ? "Checking…" : "Check file"}
            </Button>
          )
        )}
      </div>
    </form>
  );
}

function Summary({ s }: { s: ImportSummary }) {
  const names = (list: string[]) =>
    list.slice(0, 10).join(", ") + (list.length > 10 ? ` and ${list.length - 10} more` : "");
  return (
    <ul className="list-disc pl-5">
      {s.newVendors.length > 0 && (
        <li>
          {plural(s.newVendors.length, "new vendor")}: {names(s.newVendors)}
        </li>
      )}
      {s.updatedVendors.length > 0 && (
        <li>
          {plural(s.updatedVendors.length, "updated vendor")}: {names(s.updatedVendors)}
        </li>
      )}
      {s.newContacts > 0 && <li>{plural(s.newContacts, "new contact")}</li>}
      {s.updatedContacts > 0 && <li>{plural(s.updatedContacts, "updated contact")}</li>}
      {s.unchanged > 0 && <li>{plural(s.unchanged, "row")} already up to date</li>}
    </ul>
  );
}

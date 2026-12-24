"use client";

import { useState } from "react";
import type { FormState } from "@/lib/utils";
import { Field, SelectField } from "./ui/form";
import { UploadForm } from "./upload-form";

type Vendor = { id: string; name: string; trainers: { id: string; name: string }[] };

export function AddDocument({
  action,
  kinds,
  vendors,
  vendor,
}: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  kinds: [string, string][];
  vendors: Vendor[];
  vendor: string;
}) {
  const [kind, setKind] = useState(kinds[0][0]);
  const [chosen, setChosen] = useState(vendor);
  const trainers = vendors.find((v) => v.id === chosen)?.trainers ?? [];
  return (
    <UploadForm
      action={action}
      label="File"
      hint="PDF, Word, Excel, PowerPoint, PNG or JPEG, up to 4 MB."
      submit="Save document"
      pendingLabel="Saving…"
      accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
    >
      <SelectField
        label="What it is"
        name="kind"
        value={kind}
        onChange={(e) => setKind(e.target.value)}
      >
        {kinds.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Vendor"
        name="vendor"
        required
        value={chosen}
        onChange={(e) => setChosen(e.target.value)}
      >
        <option value="">Choose a vendor</option>
        {vendors.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </SelectField>
      {kind === "trainer_profile" && trainers.length > 0 && (
        <SelectField label="Trainer, if on file" name="trainer" defaultValue="">
          <option value="">Not on file</option>
          {trainers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
      )}
      <Field label="Course, if it is for one" name="course" maxLength={300} />
    </UploadForm>
  );
}

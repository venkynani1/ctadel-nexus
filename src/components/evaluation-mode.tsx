"use client";

import { useState } from "react";
import { Field, SelectField } from "./ui/form";

export function EvaluationMode() {
  const [mode, setMode] = useState("over_phone");
  return (
    <>
      <SelectField
        label="Evaluation mode"
        name="mode"
        value={mode}
        onChange={(e) => setMode(e.target.value)}
      >
        <option value="over_phone">Over Phone</option>
        <option value="in_person">In Person</option>
        <option value="questionnaire">Questionnaire Used</option>
      </SelectField>
      {mode === "questionnaire" && (
        <Field label="Questionnaire details (optional)" name="modeDetails" maxLength={100} />
      )}
    </>
  );
}

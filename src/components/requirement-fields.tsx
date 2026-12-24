import { MODES, type RequirementValues } from "@/lib/requirement";
import { Field, SelectField, TextAreaField } from "./ui/form";

/** Blank fields say "Not provided", so a gap is never mistaken for a value. */
export function RequirementFields({
  values,
  accounts,
}: {
  values: RequirementValues;
  accounts: string[];
}) {
  const text = (name: keyof RequirementValues) => ({
    name,
    defaultValue: values[name],
    placeholder: "Not provided",
  });
  return (
    <div className="group space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Course name" {...text("course")} maxLength={300} required />
        <Field
          label="Account name"
          {...text("account")}
          maxLength={200}
          list="known-accounts"
          hint="For your records. Vendor emails do not mention it."
        />
      </div>
      <datalist id="known-accounts">
        {accounts.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <TextAreaField
        label="Training topics"
        {...text("topics")}
        rows={5}
        hint="One topic on each line."
      />
      <TextAreaField label="Expected trainer profile" {...text("trainer_profile")} rows={2} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Tentative start date"
          name="start_date"
          type="date"
          defaultValue={values.start_date}
        />
        <Field
          label="Tentative end date"
          name="end_date"
          type="date"
          defaultValue={values.end_date}
        />
        <Field
          label="Dates in words"
          {...text("dates_text")}
          hint="Used when there are no exact dates."
        />
        <Field label="Training duration" {...text("duration")} />
        <SelectField label="Mode of training" name="mode" defaultValue={values.mode}>
          {MODES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </SelectField>
        <Field label="Number of participants" {...text("participants")} inputMode="numeric" />
        <Field
          label="Location"
          {...text("location")}
          className="group-has-[option[value=Virtual]:checked]:hidden"
        />
      </div>
      <TextAreaField label="Lab requirements" {...text("lab_requirements")} rows={2} />
      <TextAreaField
        label="Additional instructions"
        {...text("additional_instructions")}
        rows={3}
        hint="Vendors will see this. Remove anything internal, such as the client's name or budget."
      />
    </div>
  );
}

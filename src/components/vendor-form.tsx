import type { FormState } from "@/lib/utils";
import { ActionForm, Field, SelectField, TextAreaField } from "./ui/form";

type Vendor = {
  name: string;
  website: string | null;
  specializations: string[];
  notes: string | null;
  archived_at: Date | null;
};

export function VendorForm({
  action,
  vendor,
}: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  vendor?: Vendor;
}) {
  return (
    <ActionForm
      action={action}
      submit={vendor ? "Save vendor" : "Add vendor"}
      pendingLabel="Saving…"
    >
      <Field label="Vendor name" name="name" defaultValue={vendor?.name} maxLength={200} required />
      <Field label="Website" name="website" defaultValue={vendor?.website ?? ""} />
      <TextAreaField
        label="Specializations"
        name="specializations"
        defaultValue={vendor?.specializations.join(", ")}
        hint="Separate with commas. These are used to suggest vendors for a requirement."
      />
      <TextAreaField label="Notes" name="notes" defaultValue={vendor?.notes ?? ""} />
      {vendor && (
        <SelectField
          label="Status"
          name="status"
          defaultValue={vendor.archived_at ? "archived" : "active"}
        >
          <option value="active">Active</option>
          <option value="archived">Archived, not offered for new enquiries</option>
        </SelectField>
      )}
    </ActionForm>
  );
}

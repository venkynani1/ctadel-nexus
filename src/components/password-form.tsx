import { changePassword } from "@/app/change-password/actions";
import { ActionForm, Field } from "./ui/form";

export function PasswordForm() {
  return (
    <ActionForm
      action={changePassword}
      submit="Change password"
      pendingLabel="Changing…"
      resetOnSuccess
    >
      <Field
        label="Current password"
        name="current"
        type="password"
        autoComplete="current-password"
        required
      />
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters, with a letter and a number."
        required
      />
      <Field
        label="Repeat new password"
        name="repeat"
        type="password"
        autoComplete="new-password"
        required
      />
    </ActionForm>
  );
}

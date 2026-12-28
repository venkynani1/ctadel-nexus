import { changePassword } from "@/client/passwords";
import { ActionForm, PasswordField } from "./ui/form";

export function PasswordForm() {
  return (
    <ActionForm
      action={changePassword}
      submit="Change password"
      pendingLabel="Changing…"
      resetOnSuccess
    >
      <PasswordField
        label="Current password"
        name="current"
        autoComplete="current-password"
        required
      />
      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        hint="At least 12 characters, with a letter and a number."
        required
      />
      <PasswordField
        label="Repeat new password"
        name="repeat"
        autoComplete="new-password"
        required
      />
    </ActionForm>
  );
}

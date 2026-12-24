import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/ui/form";
import { getCurrentUser } from "@/lib/auth";
import { signIn } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <AuthShell title="Sign in">
      <ActionForm action={signIn} submit="Sign in" pendingLabel="Signing in…">
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </ActionForm>
      <p className="mt-6 text-muted">Need an account or a new password? Ask your Super Admin.</p>
    </AuthShell>
  );
}

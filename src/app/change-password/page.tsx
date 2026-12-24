import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { PasswordForm } from "@/components/password-form";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.mustChangePassword) redirect("/settings");
  return (
    <AuthShell title="Choose a new password">
      <p className="mb-5 text-muted">Replace the temporary password before you continue.</p>
      <PasswordForm />
    </AuthShell>
  );
}

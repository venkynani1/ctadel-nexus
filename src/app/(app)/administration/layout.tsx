import { AdminTabs } from "@/components/admin-tabs";
import { PageHeader } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth";

export default async function AdministrationLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("administration", "view");
  return (
    <>
      <PageHeader title="Administration" description="Users, permissions and the audit log." />
      <AdminTabs />
      {children}
    </>
  );
}

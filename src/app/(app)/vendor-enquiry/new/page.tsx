import type { Metadata } from "next";
import { Intake } from "@/components/intake";
import { PageHeader } from "@/components/ui/card";
import { aiStatus } from "@/lib/ai/config";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { ACCEPTED } from "@/lib/source-file";

export const metadata: Metadata = { title: "New requirement" };
// Reading a long document can take a while.
export const maxDuration = 120;

export default async function NewRequirement() {
  const user = await requirePermission("vendor_enquiry", "create");
  const [accounts, ai] = await Promise.all([
    withUser(
      user.id,
      (tx) =>
        tx`select name from accounts where archived_at is null and merged_into is null order by lower(name)`,
    ),
    aiStatus(),
  ]);
  return (
    <>
      <PageHeader
        title="New requirement"
        description="Nothing is saved until you confirm the details."
      />
      <Intake accounts={accounts.map((a) => a.name)} accept={ACCEPTED} aiReady={ai.connected} />
    </>
  );
}

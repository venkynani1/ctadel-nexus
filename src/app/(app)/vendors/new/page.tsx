import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui/card";
import { VendorForm } from "@/components/vendor-form";
import { requirePermission } from "@/lib/auth";
import { createVendor } from "../actions";

export const metadata: Metadata = { title: "Add vendor" };

export default async function NewVendor() {
  await requirePermission("vendors", "create");
  return (
    <>
      <PageHeader title="Add vendor" description="You can add contacts and trainers next." />
      <Card className="max-w-2xl">
        <VendorForm action={createVendor} />
      </Card>
    </>
  );
}

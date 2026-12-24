import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui/card";
import { VendorImport } from "@/components/vendor-import";
import { requirePermission } from "@/lib/auth";

export const metadata: Metadata = { title: "Import vendors" };

export default async function ImportVendorsPage() {
  await requirePermission("vendors", "manage");
  return (
    <>
      <PageHeader
        title="Import vendors"
        description="Add or update vendors and contacts from Excel."
      />
      <Card className="max-w-2xl space-y-4">
        <p>
          Use one row for each contact.{" "}
          <a
            href="/vendors/export?template"
            download
            className="font-bold text-blue-600 hover:underline"
          >
            Download the template
          </a>
        </p>
        <p className="text-muted">
          Existing vendors are matched by name and contacts by email. Blank cells change nothing,
          and nothing is ever removed.
        </p>
        <VendorImport />
      </Card>
    </>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AddDocument } from "@/components/add-document";
import { BackLink } from "@/components/back-link";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { DOCUMENT_KINDS, UPLOAD_KINDS } from "@/lib/documents/repository";
import { addDocument } from "../actions";

export const metadata: Metadata = { title: "Add a document" };
type Props = { searchParams: Promise<{ vendor?: string | string[] }> };

export default async function NewDocumentPage({ searchParams }: Props) {
  const user = await requirePermission("documents", "view");
  const { vendor } = await searchParams;
  const { kinds, vendors } = await withUser(user.id, async (tx) => ({
    kinds: await tx`select k from unnest(${[...UPLOAD_KINDS]}::text[]) k where may_add_document(k)`,
    vendors: await tx<{ id: string; name: string; trainers: { id: string; name: string }[] }[]>`
      select v.id, v.name,
             coalesce(json_agg(json_build_object('id', t.id, 'name', t.full_name)
                      order by lower(t.full_name)) filter (where t.id is not null), '[]') as trainers
      from vendors v left join vendor_trainers x on x.vendor_id = v.id
      left join trainers t on t.id = x.trainer_id and t.archived_at is null
      where v.archived_at is null group by v.id order by lower(v.name)`,
  }));
  if (!kinds.length) redirect("/no-access");
  return (
    <>
      <BackLink href="/documents">Document Repository</BackLink>
      <PageHeader
        title="Add a document"
        description="Quotations and trainer profiles that vendors sent. Other documents are saved here when the app makes them."
      />
      <Card className="max-w-2xl">
        {vendors.length === 0 ? (
          <EmptyState>Add the vendor in the Vendor Database first.</EmptyState>
        ) : (
          <AddDocument
            action={addDocument}
            kinds={kinds.map((k) => [k.k, DOCUMENT_KINDS[k.k]])}
            vendors={[...vendors]}
            vendor={vendors.some((v) => v.id === vendor) ? (vendor as string) : ""}
          />
        )}
      </Card>
    </>
  );
}

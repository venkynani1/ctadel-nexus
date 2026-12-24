import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { inputClass } from "@/components/ui/form-styles";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";

export const metadata: Metadata = { title: "Vendor Database" };
const PAGE = 50;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function VendorsPage({ searchParams }: Props) {
  const user = await requirePermission("vendors", "view");
  const params = await searchParams;
  const q = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);
  const archived = params.archived === "1";
  const page = Math.max(1, Math.min(1000, Number.parseInt(String(params.page), 10) || 1));
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;

  const rows = await withUser(
    user.id,
    (tx) => tx`
      select v.id, v.name, v.specializations, v.archived_at,
             c.name as contact, c.email,
             (select count(*)::int from vendor_contacts x
              where x.vendor_id = v.id and x.archived_at is null) as contacts,
             (select count(*)::int from vendor_trainers t where t.vendor_id = v.id) as trainers
      from vendors v
      left join vendor_contacts c on c.vendor_id = v.id and c.is_primary and c.archived_at is null
      where (v.archived_at is not null) = ${archived}
        and (${q} = '' or v.name ilike ${like} or array_to_string(v.specializations, ' ') ilike ${like}
             or exists (select 1 from vendor_contacts x where x.vendor_id = v.id
                        and (x.name ilike ${like} or x.email ilike ${like}))
             or exists (select 1 from vendor_trainers t join trainers r on r.id = t.trainer_id
                        where t.vendor_id = v.id and r.full_name ilike ${like}))
      order by lower(v.name) limit ${PAGE + 1} offset ${(page - 1) * PAGE}`,
  );
  const vendors = rows.slice(0, PAGE);
  const link = (change: Record<string, string>) =>
    `/vendors?${new URLSearchParams({ ...(q && { q }), ...(archived && { archived: "1" }), ...change })}`;

  return (
    <>
      <PageHeader
        title="Vendor Database"
        description="Vendors, contacts, trainers and quotations."
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <form className="flex min-w-64 flex-1 gap-2">
          {archived && <input type="hidden" name="archived" value="1" />}
          <label className="max-w-md flex-1">
            <span className="sr-only">Search vendors</span>
            <input
              name="q"
              defaultValue={q}
              placeholder="Search by vendor, skill, contact or trainer"
              className={inputClass}
            />
          </label>
          <button className={buttonVariants({ variant: "outline" })}>Search</button>
        </form>
        {can(user, "vendors", "manage") && (
          <Link href="/vendors/import" className={buttonVariants({ variant: "outline" })}>
            Import
          </Link>
        )}
        {can(user, "vendors", "export") && (
          <a href="/vendors/export" download className={buttonVariants({ variant: "outline" })}>
            Export
          </a>
        )}
        {can(user, "vendors", "create") && (
          <Link href="/vendors/new" className={buttonVariants()}>
            Add vendor
          </Link>
        )}
      </div>
      {vendors.length === 0 ? (
        <Card>
          <EmptyState>
            {q
              ? "No vendor matches your search."
              : archived
                ? "No vendor is archived."
                : "No vendors yet. Add one, or import your vendor list from Excel."}
          </EmptyState>
        </Card>
      ) : (
        <Card className="relative overflow-x-auto p-0">
          <table className="w-full min-w-2xl text-left">
            <caption className="sr-only">Vendors</caption>
            <thead className="bg-navy-800 text-white">
              <tr>
                <th className="px-4 py-3">Vendor</th>
                <th className="px-4 py-3">Specializations</th>
                <th className="px-4 py-3">Primary contact</th>
                <th className="px-4 py-3 text-right">Trainers</th>
              </tr>
            </thead>
            <tbody>
              {vendors.map((v) => (
                <tr key={v.id} className="border-t border-line align-top">
                  <td className="px-4 py-3">
                    <Link
                      href={`/vendors/${v.id}`}
                      className="font-bold text-blue-600 hover:underline"
                    >
                      {v.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {v.specializations.slice(0, 4).map((s: string) => (
                        <Badge key={s}>{s}</Badge>
                      ))}
                      {v.specializations.length > 4 && (
                        <span className="text-sm text-muted">
                          and {v.specializations.length - 4} more
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {v.email ? (
                      <>
                        {v.contact}
                        <span className="block text-sm text-muted">
                          {v.email}
                          {v.contacts > 1 && `, and ${v.contacts - 1} more`}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">No contact yet</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{v.trainers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        {page > 1 && (
          <Link className="text-blue-600 hover:underline" href={link({ page: String(page - 1) })}>
            Previous page
          </Link>
        )}
        {rows.length > PAGE && (
          <Link className="text-blue-600 hover:underline" href={link({ page: String(page + 1) })}>
            Next page
          </Link>
        )}
        <Link
          className="ml-auto text-muted hover:underline"
          href={archived ? "/vendors" : "/vendors?archived=1"}
        >
          {archived ? "Show active vendors" : "Show archived vendors"}
        </Link>
      </div>
    </>
  );
}

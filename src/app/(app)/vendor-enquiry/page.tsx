import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { inputClass } from "@/components/ui/form-styles";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Vendor Enquiry" };
const PAGE = 50;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function EnquiriesPage({ searchParams }: Props) {
  const user = await requirePermission("vendor_enquiry", "view");
  const params = await searchParams;
  const q = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(1000, Number.parseInt(String(params.page), 10) || 1));
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await withUser(
    user.id,
    (tx) => tx`
      select r.id, r.course_title, r.created_at, a.name as account, s.label as status
      from training_requirements r
      left join accounts a on a.id = r.account_id
      left join training_statuses s on s.key = r.status_key
      where r.archived_at is null and r.intake_source is not null
        and (${q} = '' or r.course_title ilike ${like} or a.name ilike ${like})
      order by r.created_at desc limit ${PAGE + 1} offset ${(page - 1) * PAGE}`,
  );
  const list = rows.slice(0, PAGE);
  const link = (p: number) =>
    `/vendor-enquiry?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;

  return (
    <>
      <PageHeader
        title="Vendor Enquiry"
        description="Turn a training requirement into an email you can send to vendors."
      />
      <div className="mb-5 flex flex-wrap gap-2">
        <form className="flex min-w-64 flex-1 gap-2">
          <label className="max-w-md flex-1">
            <span className="sr-only">Search requirements</span>
            <input
              name="q"
              defaultValue={q}
              placeholder="Search by course or account"
              className={inputClass}
            />
          </label>
          <button className={buttonVariants({ variant: "outline" })}>Search</button>
        </form>
        {can(user, "vendor_enquiry", "create") && (
          <Link href="/vendor-enquiry/new" className={buttonVariants()}>
            New requirement
          </Link>
        )}
      </div>
      {list.length === 0 ? (
        <Card>
          <EmptyState>
            {q
              ? "No requirement matches your search."
              : "No requirements yet. Add the first one to get its email."}
          </EmptyState>
        </Card>
      ) : (
        <Card className="relative overflow-x-auto p-0">
          <table className="w-full min-w-2xl text-left">
            <caption className="sr-only">Requirements</caption>
            <thead className="bg-navy-800 text-white">
              <tr>
                <th className="px-4 py-3">Course</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Added</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="px-4 py-3">
                    <Link
                      href={`/vendor-enquiry/${r.id}`}
                      className="font-bold text-blue-600 hover:underline"
                    >
                      {r.course_title}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    {r.account ?? <span className="text-muted">Not provided</span>}
                  </td>
                  <td className="px-4 py-3">
                    <Badge>{r.status ?? "No status"}</Badge>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <div className="mt-4 flex gap-4">
        {page > 1 && (
          <Link className="text-blue-600 hover:underline" href={link(page - 1)}>
            Previous page
          </Link>
        )}
        {rows.length > PAGE && (
          <Link className="text-blue-600 hover:underline" href={link(page + 1)}>
            Next page
          </Link>
        )}
      </div>
    </>
  );
}

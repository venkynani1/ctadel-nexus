import type { Metadata } from "next";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Field, SelectField } from "@/components/ui/form";
import { AUDIT_AREAS, auditActor, auditFilters, describeAudit, readAudit } from "@/lib/audit";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log" };
const PAGE = 50;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function AuditPage({ searchParams }: Props) {
  const actor = await requirePermission("administration", "view");
  const params = await searchParams;
  const filters = auditFilters(params);
  const before =
    typeof params.before === "string" && /^\d{1,18}$/.test(params.before) ? params.before : null;

  const rows = await withUser(actor.id, (tx) =>
    readAudit(tx, { ...filters, before, limit: PAGE + 1 }),
  );
  const page = rows.slice(0, PAGE);
  const next = rows.length > PAGE ? page[page.length - 1].id : null;
  const kept = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const filtered = Object.keys(kept).length > 0;

  return (
    <Card>
      <form key={JSON.stringify(kept)} className="mb-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Search"
            name="q"
            defaultValue={filters.q}
            placeholder="Person, action or record"
          />
          <SelectField label="About" name="area" defaultValue={filters.area}>
            <option value="">Everything</option>
            {Object.entries(AUDIT_AREAS).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectField>
          <Field label="From" name="from" type="date" defaultValue={filters.from} />
          <Field label="To" name="to" type="date" defaultValue={filters.to} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit">Show</Button>
          {can(actor, "administration", "export") && page.length > 0 && (
            <a
              href={`/administration/audit/export?${new URLSearchParams(kept)}`}
              className={buttonVariants({ variant: "outline" })}
            >
              Download as Excel
            </a>
          )}
          {filtered && (
            <Link href="/administration/audit" className="text-blue-600 hover:underline">
              Clear filters
            </Link>
          )}
        </div>
      </form>
      {page.length === 0 ? (
        <EmptyState>
          {filtered ? "Nothing in the log matches these filters." : "Nothing has been logged yet."}
        </EmptyState>
      ) : (
        <ol className="divide-y divide-line">
          {page.map((row) => (
            <li key={row.id} className="grid gap-x-4 py-3 sm:grid-cols-[11rem_1fr]">
              <time className="text-muted" dateTime={row.occurred_at.toISOString()}>
                {formatDateTime(row.occurred_at)}
              </time>
              <div className="min-w-0 break-words">
                <span className="font-bold">{auditActor(row)}</span> {describeAudit(row)}
              </div>
            </li>
          ))}
        </ol>
      )}
      {next && (
        <Link
          href={`/administration/audit?${new URLSearchParams({ ...kept, before: next })}`}
          className={buttonVariants({ variant: "outline", className: "mt-4" })}
        >
          Older entries
        </Link>
      )}
    </Card>
  );
}

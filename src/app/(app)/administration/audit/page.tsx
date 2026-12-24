import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { inputClass } from "@/components/ui/form-styles";
import { requirePermission } from "@/lib/auth";
import { auditActor, describeAudit, readAudit } from "@/lib/audit";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log" };
const PAGE = 50;

type Props = { searchParams: Promise<{ q?: string | string[]; before?: string | string[] }> };

export default async function AuditPage({ searchParams }: Props) {
  const actor = await requirePermission("administration", "view");
  const params = await searchParams;
  const q = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);
  const before =
    typeof params.before === "string" && /^\d{1,18}$/.test(params.before) ? params.before : null;

  const rows = await withUser(actor.id, (tx) => readAudit(tx, { q, before, limit: PAGE + 1 }));
  const page = rows.slice(0, PAGE);
  const next = rows.length > PAGE ? page[page.length - 1].id : null;

  return (
    <Card>
      <form className="mb-4 flex max-w-lg gap-2">
        <label className="flex-1">
          <span className="sr-only">Search the audit log</span>
          <input
            name="q"
            defaultValue={q}
            placeholder="Search by person, action or record"
            className={inputClass}
          />
        </label>
        <button className={buttonVariants({ variant: "outline" })}>Search</button>
      </form>
      {page.length === 0 ? (
        <EmptyState>
          {q ? "Nothing in the log matches your search." : "Nothing has been logged yet."}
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
          href={`/administration/audit?${new URLSearchParams({ ...(q && { q }), before: next })}`}
          className={buttonVariants({ variant: "outline", className: "mt-4" })}
        >
          Older entries
        </Link>
      )}
    </Card>
  );
}

import { useState } from "react";
import { exportAudit } from "@/client/files";
import type { PageProps } from "@/client/page";
import { Link } from "@/client/router";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Field, Message, SelectField } from "@/components/ui/form";
import { AUDIT_AREAS, auditActor, auditFilters, describeAudit, type AuditEntry } from "@/lib/audit";
import { can } from "@/lib/modules";
import { formatDateTime } from "@/lib/utils";

export const title = "Audit log";
const PAGE = 50;

export default function AuditPage({
  data: { rows },
  user: actor,
  search,
}: PageProps<{ rows: AuditEntry[] }>) {
  const filters = auditFilters(search);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
            <Button
              type="button"
              variant="outline"
              disabled={exporting}
              onClick={() => {
                setExporting(true);
                setError(null);
                exportAudit(kept)
                  .catch((e: Error) => setError(e.message))
                  .finally(() => setExporting(false));
              }}
            >
              {exporting ? "Making the file…" : "Download as Excel"}
            </Button>
          )}
          {filtered && (
            <Link href="/administration/audit" className="text-blue-600 hover:underline">
              Clear filters
            </Link>
          )}
        </div>
      </form>
      {error && <Message state={{ error }} />}
      {page.length === 0 ? (
        <EmptyState>
          {filtered ? "Nothing in the log matches these filters." : "Nothing has been logged yet."}
        </EmptyState>
      ) : (
        <ol className="divide-y divide-line">
          {page.map((row) => (
            <li key={row.id} className="grid gap-x-4 py-3 sm:grid-cols-[11rem_1fr]">
              <time className="text-muted" dateTime={row.occurred_at}>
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

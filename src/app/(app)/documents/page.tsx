import type { Metadata } from "next";
import Link from "next/link";
import { listParams, PAGE, Pager } from "@/components/pager";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, Field, SelectField } from "@/components/ui/form";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { can, requirePermission, type CurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import {
  DOCUMENT_KINDS,
  FILE_TYPES,
  fileSize,
  filterChoices,
  readFilters,
  recordPage,
  repositoryItems,
  UPLOAD_KINDS,
  type Filters,
  type RepositoryItem,
} from "@/lib/documents/repository";
import { formatDateTime } from "@/lib/utils";
import { setArchived } from "./actions";

export const metadata: Metadata = { title: "Document Repository" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function DocumentsPage({ searchParams }: Props) {
  const user = await requirePermission("documents", "view");
  const params = await searchParams;
  const { page, offset } = listParams(params);
  const mayArchive = can(user, "documents", "edit");
  const read = readFilters(params);
  const f = { ...read, archived: read.archived && mayArchive };

  const { items, choices, mayAdd, database } = await withUser(user.id, async (tx) => ({
    items: await repositoryItems(tx, f, PAGE + 1, offset),
    choices: await filterChoices(tx),
    mayAdd: (
      await tx`select may_add_document('vendor_quotation') or may_add_document('trainer_profile') as yes`
    )[0].yes as boolean,
    database: can(user, "documents", "manage")
      ? ((await tx`select pg_database_size(current_database())::float8 as bytes`)[0]
          .bytes as number)
      : null,
  }));
  const { archived, q, ...rest } = f;
  const kept = {
    ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)),
    ...(archived && { archived: "1" }),
  };
  const filtered = Boolean(q) || Object.keys(kept).length > 0;

  return (
    <>
      <PageHeader
        title="Document Repository"
        description="Everything the team generated, uploaded and sent, in one place."
      />
      <FilterForm f={f} choices={choices} mayArchive={mayArchive} filtered={filtered} />
      {mayAdd && (
        <p className="mb-5">
          <Link href="/documents/new" className={buttonVariants({ variant: "outline" })}>
            Add a quotation or trainer profile
          </Link>
        </p>
      )}
      {items.length === 0 ? (
        <Card>
          <EmptyState>
            {filtered ? "No document matches these filters." : "No documents yet."}
          </EmptyState>
        </Card>
      ) : (
        <ListTable
          caption="Documents"
          head={["Document", "Course and account", "Vendor", "Created", "Open"]}
        >
          {items.slice(0, PAGE).map((i) => (
            <tr key={i.id} className={rowClass}>
              <td className={`${cellClass} max-w-sm break-words`}>
                <span className="font-bold">{i.name}</span>
                <span className="block text-sm text-muted">
                  {DOCUMENT_KINDS[i.kind]}
                  {i.size_bytes !== null && `, ${fileSize(i.size_bytes)}`}
                </span>
                {i.archived_at && <Badge tone="warn">Archived</Badge>}
              </td>
              <td className={cellClass}>
                {i.course}
                {i.account && <span className="block text-sm text-muted">{i.account}</span>}
              </td>
              <td className={cellClass}>
                {i.vendor}
                {i.trainer && <span className="block text-sm text-muted">{i.trainer}</span>}
              </td>
              <td className={cellClass}>
                {formatDateTime(i.created_at)}
                <span className="block text-sm text-muted">{i.person}</span>
              </td>
              <td className={cellClass}>
                <Links item={i} user={user} />
                {mayArchive && (UPLOAD_KINDS as readonly string[]).includes(i.kind) && (
                  <ActionForm
                    action={setArchived.bind(null, i.id, !i.archived_at)}
                    submit={i.archived_at ? "Restore" : "Archive"}
                    pendingLabel="Saving…"
                    variant="outline"
                    className="mt-2"
                  />
                )}
              </td>
            </tr>
          ))}
        </ListTable>
      )}
      <Pager path="/documents" q={q} page={page} more={items.length > PAGE} params={kept} />
      {database !== null && (
        <p className="mt-6 text-sm text-muted">
          The database, which also holds the files, uses {fileSize(database)}. The free Supabase
          plan allows 500 MB.
        </p>
      )}
    </>
  );
}

const linkClass = "block whitespace-nowrap text-blue-600 hover:underline";

function Links({ item: i, user }: { item: RepositoryItem; user: CurrentUser }) {
  const page = recordPage(i);
  const area =
    (
      {
        vendor_quotation: "vendor_commercials",
        trainer_profile: "vendors",
        trainer_evaluation: "trainer_evaluation",
        training_feedback: "training_feedback",
      } as const
    )[i.kind] ?? "training_reports";
  const mayDownload =
    i.source === "document"
      ? can(user, "documents", "export") || can(user, area, "export")
      : i.source === "workbook" &&
        (can(user, "master_data", "export") || can(user, "master_data", "manage"));
  const href = i.source === "workbook" ? `/master-data/${i.id}/file` : `/documents/${i.id}`;
  const opens = ["pdf", "png", "jpg"].includes(i.file_type ?? "");
  // Remaking a report needs its own permission, so the link is only for people who have it.
  const showPage = page && (!i.report_year || can(user, "training_reports", "create"));
  return (
    <>
      {mayDownload && opens && (
        <a href={`${href}?view`} target="_blank" rel="noreferrer" className={linkClass}>
          Preview<span className="sr-only"> {i.name}</span>
        </a>
      )}
      {mayDownload && (
        <a href={href} className={linkClass}>
          Download<span className="sr-only"> {i.name}</span>
        </a>
      )}
      {showPage && (
        <Link href={page} className={linkClass}>
          {i.source === "enquiry" ? "Open email" : "Open record"}
          <span className="sr-only"> for {i.name}</span>
        </Link>
      )}
      {i.copy_url && (
        <a href={i.copy_url} target="_blank" rel="noreferrer" className={linkClass}>
          Copy in Microsoft 365
        </a>
      )}
    </>
  );
}

function FilterForm({
  f,
  choices,
  mayArchive,
  filtered,
}: {
  f: Filters;
  choices: Awaited<ReturnType<typeof filterChoices>>;
  mayArchive: boolean;
  filtered: boolean;
}) {
  const list = (label: string, name: "account" | "vendor" | "person", values: string[]) => (
    <SelectField label={label} name={name} defaultValue={f[name]}>
      <option value="">Any</option>
      {values.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </SelectField>
  );
  const pairs = (values: Record<string, string>) =>
    Object.entries(values).map(([key, label]) => (
      <option key={key} value={key}>
        {label}
      </option>
    ));
  return (
    <Card className="mb-5">
      {/* A new key makes the fields follow the address after Clear or Back. */}
      <form key={JSON.stringify(f)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Search"
            name="q"
            defaultValue={f.q}
            placeholder="Name, course, account, vendor or trainer"
            className="sm:col-span-2"
          />
          <SelectField label="Document" name="kind" defaultValue={f.kind}>
            <option value="">Any</option>
            {pairs(DOCUMENT_KINDS)}
          </SelectField>
          <SelectField label="File type" name="type" defaultValue={f.type}>
            <option value="">Any</option>
            {pairs(FILE_TYPES)}
          </SelectField>
          {list("Account", "account", choices.accounts)}
          {list("Vendor", "vendor", choices.vendors)}
          {list("Created by", "person", choices.people)}
          <div className="grid grid-cols-2 gap-2">
            <Field label="From" name="from" type="date" defaultValue={f.from} />
            <Field label="To" name="to" type="date" defaultValue={f.to} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit">Show</Button>
          {filtered && (
            <Link href="/documents" className="text-blue-600 hover:underline">
              Clear filters
            </Link>
          )}
          {mayArchive && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="archived"
                value="1"
                defaultChecked={f.archived}
                className="size-5 accent-blue-600"
              />
              Archived files only
            </label>
          )}
        </div>
      </form>
    </Card>
  );
}

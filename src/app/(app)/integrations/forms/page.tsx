import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/back-link";
import { Problem } from "@/components/integration-status";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, SelectField } from "@/components/ui/form";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { integrationStatus, type DriveConfig } from "@/lib/microsoft/app";
import type { FormMapping } from "@/lib/microsoft/forms";
import { getList, listColumns, listLists } from "@/lib/microsoft/graph";
import { MicrosoftError } from "@/lib/microsoft/oauth";
import { removeForm, saveForm } from "../actions";

export const metadata: Metadata = { title: "Microsoft Forms" };
export const maxDuration = 120;
type Props = { searchParams: Promise<{ list?: string | string[] }> };
type Connection = { id: string; name: string; external_form_id: string; mapping: FormMapping };

const PARTS = [
  ["training", "Training name", true],
  ["admin", "Training Administration score", true],
  ["material", "Training Design and Methodology score", true],
  ["trainer", "Trainer Delivery score", true],
  ["overall", "Overall rating", false],
  ["submitted", "Time submitted", false],
] as const;

export default async function FormsPage({ searchParams }: Props) {
  const user = await requirePermission("integrations", "manage");
  const { list } = await searchParams;
  const status = await integrationStatus();
  const site = (status.sharepoint.config as DriveConfig).site;
  const ready = status.sharepoint.status === "connected" && site;
  const connections = await withUser(
    user.id,
    (tx) => tx<Connection[]>`select id, name, external_form_id, mapping from forms_connections
                             where active order by name`,
  );
  let choose: React.ReactNode = null;
  if (ready) {
    try {
      choose =
        typeof list === "string" && list
          ? await mapColumns(site.id, list, connections)
          : await chooseList(site.id);
    } catch (cause) {
      if (!(cause instanceof MicrosoftError)) throw cause;
      choose = <Problem text={cause.message} />;
    }
  }
  return (
    <>
      <BackLink />
      <PageHeader
        title="Microsoft Forms"
        description="Microsoft offers no supported way to read a form's responses directly. A Power Automate flow copies them to a SharePoint list, and this app reads the list."
      />
      <div className="max-w-3xl space-y-5">
        <Card>
          <CardTitle className="mb-3">Connected forms</CardTitle>
          <Problem text={status.microsoft_forms.last_error} />
          {connections.length === 0 ? (
            <EmptyState>No form is connected yet.</EmptyState>
          ) : (
            <ul className="space-y-4">
              {connections.map((c) => (
                <li key={c.id} className="border-t border-line pt-4">
                  <p className="mb-2 font-bold break-words text-navy-800">{c.name}</p>
                  <div className="flex flex-wrap items-start gap-3">
                    {c.mapping.siteId === site?.id && (
                      <Link
                        href={`/integrations/forms?list=${encodeURIComponent(c.mapping.listId)}`}
                        className={buttonVariants({ variant: "outline" })}
                      >
                        Change columns
                      </Link>
                    )}
                    <ActionForm
                      action={removeForm.bind(null, c.id)}
                      submit="Stop reading"
                      pendingLabel="Saving…"
                      variant="danger"
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {ready ? (
          choose
        ) : (
          <Card>
            <p className="mb-4">Connect SharePoint and choose your site first.</p>
            <Link href="/integrations/sharepoint" className={buttonVariants()}>
              Set up SharePoint
            </Link>
          </Card>
        )}
      </div>
    </>
  );
}

async function chooseList(siteId: string) {
  const lists = await listLists(siteId);
  return (
    <Card>
      <CardTitle className="mb-1">Add a form</CardTitle>
      <p className="mb-4 text-muted">
        Choose the list that your Power Automate flow fills. The setup guide explains how to make
        both.
      </p>
      {lists.length === 0 ? (
        <EmptyState>This site has no list yet.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {lists.map((l) => (
            <li key={l.id}>
              <Link
                href={`/integrations/forms?list=${encodeURIComponent(l.id)}`}
                className="font-bold break-words text-blue-600 hover:underline"
              >
                {l.displayName}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function mapColumns(siteId: string, listId: string, connections: Connection[]) {
  const [list, columns] = await Promise.all([getList(siteId, listId), listColumns(siteId, listId)]);
  const saved = connections.find((c) => c.external_form_id === `${siteId}|${list.id}`)?.mapping
    .columns;
  return (
    <Card>
      <CardTitle className="mb-1 break-words">Columns of {list.displayName}</CardTitle>
      <p className="mb-4 text-muted">
        Match each part of the feedback form to a column. Only these columns are read, so names and
        email addresses stay in Microsoft. Scores must be numbers from 0 to 5.
      </p>
      <ActionForm
        action={saveForm.bind(null, list.id)}
        submit="Save and read responses"
        pendingLabel="Reading responses…"
      >
        {PARTS.map(([name, label, required]) => (
          <SelectField
            key={name}
            label={label}
            name={name}
            defaultValue={saved?.[name] ?? ""}
            required={required}
          >
            <option value="">
              {required
                ? "Choose a column"
                : name === "overall"
                  ? "Not asked: use the average of the three scores"
                  : "Use the time the row was added"}
            </option>
            {columns.map((c) => (
              <option key={c.name} value={c.name}>
                {c.displayName}
              </option>
            ))}
          </SelectField>
        ))}
        <fieldset>
          <legend className="mb-1 font-bold text-navy-800">Participant comments</legend>
          <div className="space-y-2">
            {columns.map((c) => (
              <label key={c.name} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="comments"
                  value={c.name}
                  defaultChecked={saved?.comments.includes(c.name)}
                  className="size-5 accent-blue-600"
                />
                {c.displayName}
              </label>
            ))}
          </div>
        </fieldset>
      </ActionForm>
      <p className="mt-4">
        <Link href="/integrations/forms" className="text-blue-600 hover:underline">
          Choose another list
        </Link>
      </p>
    </Card>
  );
}

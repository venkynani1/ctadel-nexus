import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { UploadForm } from "@/components/upload-form";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { dateRange } from "@/lib/dates";
import { withUser } from "@/lib/db";
import { accountLogos } from "@/lib/reports/logos";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { removeLogo, saveLogo, separate, showAs } from "../actions";

export const metadata: Metadata = { title: "Account" };
type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AccountPage({ params, searchParams }: Props) {
  const user = await requirePermission("master_data", "view");
  const manage = can(user, "master_data", "manage");
  const { id } = await params;
  const { as } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await withUser(user.id, async (tx) => {
    const [account] = await tx`
      select a.id, a.name, a.merged_into, a.logo_path is not null as uploaded from accounts a
      where a.id = ${id}`;
    if (!account) return null;
    return {
      account,
      spellings: await tx`
        select id, name from accounts where merged_into = ${id} order by lower(name)`,
      names: await tx`
        select name from accounts where merged_into is null and archived_at is null and id <> ${id}
        order by lower(name)`,
      trainings: await tx`
        select b.id, b.course_title, b.start_date::text as start, b.end_date::text as end, b.source,
               b.source_status, a.name as spelling
        from training_batches b join account_names n on n.id = b.account_id
        join accounts a on a.id = b.account_id
        where n.account_id = ${id} and b.archived_at is null
        order by b.start_date desc nulls last, b.course_title limit 100`,
      logo: (await accountLogos(tx, [account.name])).has(account.name.toLowerCase()),
    };
  });
  if (!found) notFound();
  const { account, spellings, names, trainings, logo } = found;
  if (account.merged_into) redirect(`/master-data/accounts/${account.merged_into}`);
  return (
    <>
      <PageHeader title={account.name} />
      <p className="mb-5">
        <Link href="/master-data/accounts" className="text-blue-600 hover:underline">
          Back to accounts
        </Link>
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-1">Name in reports</CardTitle>
          <p className="mb-4 text-muted">
            Pick another account to join this one to it, or type a corrected spelling. The workbook
            and its records do not change, and later uploads follow the same choice.
          </p>
          {manage ? (
            <ActionForm
              action={showAs.bind(null, id)}
              submit="Show under this name"
              pendingLabel="Saving…"
            >
              <Field
                label="Show this account as"
                name="name"
                list="account-names"
                defaultValue={typeof as === "string" ? as.slice(0, 200) : account.name}
                maxLength={200}
                required
              />
              <datalist id="account-names">
                {names.map((n) => (
                  <option key={n.name} value={n.name} />
                ))}
              </datalist>
            </ActionForm>
          ) : (
            <p>Only people who manage master data can change this.</p>
          )}
          {spellings.length > 0 && (
            <>
              <h3 className="mt-5 mb-2 font-bold text-navy-800">Spellings joined here</h3>
              <ul className="divide-y divide-line">
                {spellings.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                    <span>{s.name}</span>
                    {manage && (
                      <ActionForm
                        action={separate.bind(null, s.id)}
                        submit="Separate"
                        pendingLabel="Saving…"
                        variant="outline"
                      />
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Card>
          <CardTitle className="mb-1">Logo</CardTitle>
          <p className="mb-4 text-muted">
            {logo
              ? "The PowerPoint report shows this logo next to the name."
              : "There is no logo yet, so the PowerPoint report shows the name only."}
          </p>
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element -- needs the signed-in session
            <img
              src={`/master-data/accounts/${id}/logo`}
              alt={`${account.name} logo`}
              className="mb-4 h-16 max-w-full object-contain object-left"
            />
          )}
          {manage && (
            <UploadForm
              action={saveLogo.bind(null, id)}
              label="New logo"
              hint="PNG or JPEG, up to 1 MB. Use only a logo this account allows you to use."
              accept=".png,.jpg,.jpeg"
              submit="Save logo"
              pendingLabel="Saving…"
            />
          )}
          {manage && account.uploaded && (
            <ActionForm
              action={removeLogo.bind(null, id)}
              submit="Remove uploaded logo"
              pendingLabel="Removing…"
              variant="outline"
              className="mt-4"
            />
          )}
        </Card>
        <Card className="min-w-0 lg:col-span-2">
          <CardTitle className="mb-3">Trainings</CardTitle>
          {trainings.length === 0 ? (
            <EmptyState>No trainings are recorded for this account.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {trainings.map((t) => (
                <li key={t.id} className="py-2">
                  {t.course_title}
                  <span className="block text-sm text-muted">
                    {[
                      dateRange(t.start, t.end),
                      t.source_status,
                      WORKBOOK_NAMES[t.source as WorkbookKind],
                      t.spelling !== account.name && `written as ${t.spelling}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

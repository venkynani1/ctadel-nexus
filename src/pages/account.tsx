import { useEffect } from "react";
import type { PageProps } from "@/client/page";
import { Link, navigate } from "@/client/router";
import { UploadForm } from "@/components/upload-form";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, Field } from "@/components/ui/form";
import { can } from "@/lib/modules";
import { dateRange } from "@/lib/dates";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook-names";
import { action } from "@/client/api";
import { saveLogo } from "@/client/files";
import { Missing } from "@/components/missing";

export const title = "Account";

type Data = {
  account: { id: string; name: string; merged_into: string | null; uploaded: boolean } | null;
  spellings: { id: string; name: string }[];
  names: { name: string }[];
  trainings: {
    id: string;
    course_title: string;
    start: string | null;
    end: string | null;
    source: WorkbookKind;
    source_status: string | null;
    spelling: string;
  }[];
  /** `version` changes with the picture, so the one on screen is always the current one. */
  logo: { id: string; version: string } | null;
};

export default function AccountPage({ data, user, id, search }: PageProps<Data>) {
  const { account, spellings, names, trainings, logo } = data;
  const manage = can(user, "master_data", "manage");
  const as = search.as;
  const target = account?.merged_into;
  useEffect(() => {
    if (target) navigate(`/master-data/accounts/${target}`, { replace: true });
  }, [target]);
  if (!account) return <Missing />;
  if (target) return null;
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
              action={action("show-account-as", { id })}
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
                        action={action("separate-account", { id: s.id })}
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
            <img
              src={`/api/logo?id=${id}&v=${logo.version}`}
              alt={`${account.name} logo`}
              className="mb-4 h-16 max-w-full object-contain object-left"
            />
          )}
          {manage && (
            <UploadForm
              action={saveLogo(id)}
              label="New logo"
              hint="PNG or JPEG, up to 1 MB. Use only a logo this account allows you to use."
              accept=".png,.jpg,.jpeg"
              submit="Save logo"
              pendingLabel="Saving…"
            />
          )}
          {manage && account.uploaded && (
            <ActionForm
              action={action("remove-logo", { id })}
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

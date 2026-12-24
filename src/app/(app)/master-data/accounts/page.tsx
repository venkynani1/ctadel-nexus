import type { Metadata } from "next";
import Link from "next/link";
import { listParams, SearchBox } from "@/components/pager";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { similarAccounts, type Account } from "@/lib/accounts";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { accountLogos } from "@/lib/reports/logos";

export const metadata: Metadata = { title: "Accounts" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function AccountsPage({ searchParams }: Props) {
  const user = await requirePermission("master_data", "view");
  const manage = can(user, "master_data", "manage");
  const { q } = listParams(await searchParams);
  const { accounts, logos } = await withUser(user.id, async (tx) => {
    const accounts = await tx<(Account & { spellings: string[] })[]>`
      select n.account_id as id, n.name, count(b.id)::int as trainings,
             coalesce(array_agg(distinct a.name) filter (where a.id <> n.account_id), '{}') as spellings
      from account_names n join accounts a on a.id = n.id and a.archived_at is null
      left join training_batches b on b.account_id = a.id and b.archived_at is null
      group by n.account_id, n.name order by lower(n.name)`;
    return {
      accounts,
      logos: await accountLogos(
        tx,
        accounts.map((a) => a.name),
      ),
    };
  });
  const pairs = manage ? similarAccounts([...accounts]) : [];
  const shown = accounts.filter((a) =>
    [a.name, ...a.spellings].some((n) => n.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      <PageHeader
        title="Accounts"
        description="Join different spellings of one account, and choose its logo for the PowerPoint report."
      />
      <p className="mb-5">
        <Link href="/master-data" className="text-blue-600 hover:underline">
          Back to Master Data Management
        </Link>
      </p>
      {pairs.length > 0 && (
        <Card className="mb-5">
          <CardTitle>Possibly the same account</CardTitle>
          <ul className="mt-3 divide-y divide-line">
            {pairs.map(({ keep, join }) => (
              <li
                key={keep.id + join.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  {join.name} ({join.trainings}) and {keep.name} ({keep.trainings})
                </span>
                <Link
                  href={`/master-data/accounts/${join.id}?as=${encodeURIComponent(keep.name)}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  Compare and join
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="mb-5 flex">
        <SearchBox q={q} label="Search accounts" placeholder="Search by account name" />
      </div>
      {shown.length === 0 ? (
        <Card>
          <EmptyState>{q ? "No account matches your search." : "No accounts yet."}</EmptyState>
        </Card>
      ) : (
        <ListTable caption="Accounts" head={["Account", "Logo", "Trainings", "Other spellings"]}>
          {shown.map((a) => (
            <tr key={a.id} className={rowClass}>
              <td className={cellClass}>
                <Link
                  href={`/master-data/accounts/${a.id}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  {a.name}
                </Link>
              </td>
              <td className={cellClass}>
                {logos.has(a.name.toLowerCase()) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- needs the signed-in session
                  <img
                    src={`/master-data/accounts/${a.id}/logo`}
                    alt={`${a.name} logo`}
                    loading="lazy"
                    className="h-7 max-w-28 object-contain object-left"
                  />
                ) : (
                  <span className="text-muted">Name only</span>
                )}
              </td>
              <td className={cellClass}>{a.trainings}</td>
              <td className={cellClass}>{a.spellings.join(", ")}</td>
            </tr>
          ))}
        </ListTable>
      )}
    </>
  );
}

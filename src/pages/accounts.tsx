import type { PageProps } from "@/client/page";
import { Link } from "@/client/router";
import { UploadLogos } from "@/components/upload-logos";
import { SearchBox } from "@/components/pager";
import { listParams } from "@/lib/paging";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { similarAccounts, type Account } from "@/lib/accounts";
import { can } from "@/lib/modules";

export const title = "Accounts";

type Data = { accounts: (Account & { spellings: string[] })[]; logos: { id: string }[] };

export default function AccountsPage({ data, user, search }: PageProps<Data>) {
  const { accounts } = data;
  const manage = can(user, "master_data", "manage");
  const { q } = listParams(search);
  const logos = new Set(data.logos.map((l) => l.id));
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
          Back to Master Data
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
      {manage && accounts.length > 0 && <UploadLogos accounts={accounts} withLogo={logos} />}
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
                {logos.has(a.id) ? (
                  <img
                    src={`/api/logo?id=${a.id}`}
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

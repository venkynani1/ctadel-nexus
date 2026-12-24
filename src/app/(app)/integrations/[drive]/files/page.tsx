import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { UploadForm } from "@/components/upload-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, SelectField } from "@/components/ui/form";
import { cellClass, ListTable, rowClass } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth";
import {
  DRIVES,
  integrationStatus,
  isDriveKey,
  type DriveConfig,
  type DriveKey,
} from "@/lib/microsoft/app";
import { PURPOSES } from "@/lib/microsoft/copies";
import { getItem, listFolder, listLibraries, listVersions, myDrive } from "@/lib/microsoft/graph";
import { MicrosoftError } from "@/lib/microsoft/oauth";
import { formatDateTime } from "@/lib/utils";
import { WORKBOOK_NAMES } from "@/lib/workbook";
import { uploadRemote, saveFolder, watchWorkbook } from "../../actions";

export const metadata: Metadata = { title: "Browse files" };
export const maxDuration = 120;

type Search = { in?: string | string[]; folder?: string | string[]; file?: string | string[] };
type Props = { params: Promise<{ drive: string }>; searchParams: Promise<Search> };

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const when = (iso?: string) => (iso ? formatDateTime(new Date(iso)) : "");
const linkClass = "font-bold text-blue-600 hover:underline break-words";

export default async function FilesPage({ params, searchParams }: Props) {
  await requirePermission("integrations", "manage");
  const { drive: key } = await params;
  if (!isDriveKey(key)) notFound();
  const search = await searchParams;
  const one = (v?: string | string[]) => (typeof v === "string" && v ? v : null);
  const status = await integrationStatus();
  if (status[key].status !== "connected") redirect(`/integrations/${key}`);
  const site = (status[key].config as DriveConfig).site;
  let content: React.ReactNode;
  try {
    const driveId = one(search.in);
    const file = one(search.file);
    content = !driveId
      ? await libraries(key, site?.id)
      : file
        ? await fileDetails(key, driveId, file)
        : await folder(key, driveId, one(search.folder) ?? "root");
  } catch (cause) {
    if (!(cause instanceof MicrosoftError)) throw cause;
    content = (
      <p role="alert" className="rounded-lg bg-bad-tint px-4 py-3 text-bad">
        {cause.message}
      </p>
    );
  }
  return (
    <>
      <BackLink href={`/integrations/${key}`}>{DRIVES[key].name}</BackLink>
      <PageHeader title={`Browse ${DRIVES[key].name}`} description={site?.name} />
      {content}
    </>
  );
}

const address = (key: DriveKey, values: Record<string, string>) =>
  `/integrations/${key}/files?${new URLSearchParams(values)}`;

async function libraries(key: DriveKey, siteId?: string) {
  if (key === "onedrive") redirect(address(key, { in: (await myDrive()).id }));
  if (!siteId) redirect(`/integrations/${key}`);
  const found = await listLibraries(siteId);
  return (
    <Card>
      <CardTitle className="mb-3">Document libraries</CardTitle>
      {found.length === 0 ? (
        <EmptyState>This site has no document library.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {found.map((l) => (
            <li key={l.id}>
              <Link href={address(key, { in: l.id })} className={linkClass}>
                {l.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function folder(key: DriveKey, driveId: string, folderId: string) {
  const [here, { items, more }] = await Promise.all([
    getItem(key, driveId, folderId),
    listFolder(key, driveId, folderId),
  ]);
  const up = here.parentReference?.id;
  const sorted = items.toSorted(
    (a, b) => Number(!a.folder) - Number(!b.folder) || a.name.localeCompare(b.name),
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold break-words text-navy-800">
          {up ? here.name : "Top folder"}
        </h2>
        {up ? (
          <Link
            href={address(key, { in: driveId, folder: up })}
            className="text-blue-600 hover:underline"
          >
            Up one folder
          </Link>
        ) : (
          key === "sharepoint" && (
            <Link href={`/integrations/${key}/files`} className="text-blue-600 hover:underline">
              All libraries
            </Link>
          )
        )}
      </div>
      {items.length === 0 ? (
        <Card>
          <EmptyState>This folder is empty.</EmptyState>
        </Card>
      ) : (
        <ListTable caption="Folders and files" head={["Name", "Size", "Changed"]}>
          {sorted.map((i) => (
            <tr key={i.id} className={rowClass}>
              <td className={cellClass}>
                <Link
                  href={address(key, { in: driveId, [i.folder ? "folder" : "file"]: i.id })}
                  className={linkClass}
                >
                  {i.name}
                </Link>
              </td>
              <td className={cellClass}>{i.folder ? "Folder" : size(i.size)}</td>
              <td className={cellClass}>{when(i.lastModifiedDateTime)}</td>
            </tr>
          ))}
        </ListTable>
      )}
      {more && (
        <p className="text-muted">
          Only the first {items.length} are shown. Open the folder in Microsoft to see the rest.
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-3">Save new files in this folder</CardTitle>
          <ActionForm
            action={saveFolder.bind(null, key, driveId, here.id)}
            submit="Use this folder"
            pendingLabel="Saving…"
          >
            <SelectField label="Use it for" name="purpose">
              {Object.entries(PURPOSES).map(([value, p]) => (
                <option key={value} value={value}>
                  {p.name}
                </option>
              ))}
            </SelectField>
          </ActionForm>
        </Card>
        <Card>
          <CardTitle className="mb-3">Upload a file here</CardTitle>
          <UploadForm
            action={uploadRemote.bind(null, key, driveId, here.id)}
            label="File"
            accept=".xlsx,.pptx,.docx,.pdf"
            hint="Excel, PowerPoint, Word or PDF, up to 4 MB. A file with the same name is never replaced."
            submit="Upload"
            pendingLabel="Uploading…"
          />
        </Card>
      </div>
    </div>
  );
}

async function fileDetails(key: DriveKey, driveId: string, fileId: string) {
  const file = await getItem(key, driveId, fileId);
  // OneDrive and some libraries keep no versions. The file itself is still useful then.
  const versions = await listVersions(key, driveId, fileId).catch((cause) => {
    if (cause instanceof MicrosoftError) return [];
    throw cause;
  });
  const download = (version?: string) =>
    `/integrations/${key}/download?${new URLSearchParams({ in: driveId, file: fileId, ...(version && { version }) })}`;
  return (
    <div className="max-w-3xl space-y-5">
      <Card>
        <CardTitle className="mb-1 break-words">{file.name}</CardTitle>
        <p className="mb-4 text-muted">
          {size(file.size)}, changed {when(file.lastModifiedDateTime)}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a href={download()} className={buttonVariants()}>
            Download
          </a>
          {/^https:/.test(file.webUrl) && (
            <a
              href={file.webUrl}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "outline" })}
            >
              Open in Microsoft
            </a>
          )}
          {file.parentReference?.id && (
            <Link
              href={address(key, { in: driveId, folder: file.parentReference.id })}
              className="text-blue-600 hover:underline"
            >
              Back to the folder
            </Link>
          )}
        </div>
      </Card>
      {/\.xlsx$/i.test(file.name) && (
        <Card>
          <CardTitle className="mb-2">Use as a master workbook</CardTitle>
          <p className="mb-4 text-muted">
            Each synchronization checks this file. A change opens an import preview that you confirm
            in Master Data. Nothing is imported by itself.
          </p>
          <ActionForm
            action={watchWorkbook.bind(null, key, driveId, fileId)}
            submit="Use this file"
            pendingLabel="Saving…"
          >
            <SelectField label="This is the workbook for" name="kind">
              {Object.entries(WORKBOOK_NAMES).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </SelectField>
          </ActionForm>
        </Card>
      )}
      {versions.length > 1 && (
        <Card>
          <CardTitle className="mb-3">Earlier versions</CardTitle>
          <ul className="space-y-2">
            {versions.slice(1).map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-x-4">
                <a href={download(v.id)} className={linkClass}>
                  Version {v.id}
                </a>
                <span className="text-muted">
                  {[when(v.lastModifiedDateTime), v.lastModifiedBy?.user?.displayName, size(v.size)]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

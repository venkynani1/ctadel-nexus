import "server-only";
import { withSystem } from "../db";
import { openPreview, readWorkbook } from "../import-preview";
import { FileError } from "../source-file";
import { WORKBOOK_NAMES, type WorkbookKind } from "../workbook";
import { DRIVES, isDriveKey, type DriveKey } from "./app";
import { sendCopies } from "./copies";
import { pullResponses } from "./forms";
import { downloadItem, getItem, getSite, myDrive } from "./graph";
import { accessToken, MicrosoftError } from "./oauth";

type SyncKey = DriveKey | "microsoft_forms";
export type SyncResult = { key: SyncKey; ok: boolean; message: string };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Some of the work was done, and something needs attention. */
class Unfinished extends Error {}

type Source = {
  workbook_id: string;
  kind: WorkbookKind;
  integration_key: DriveKey;
  drive_id: string;
  item_id: string;
  last_content_tag: string | null;
};

/**
 * Compares the watched file when it has changed. This only ever opens a preview:
 * a Super Admin still has to confirm it, exactly as after an upload.
 */
export async function checkWorkbook(source: Source, userId: string | null, force = false) {
  const key = source.integration_key;
  const name = WORKBOOK_NAMES[source.kind];
  const item = await getItem(key, source.drive_id, source.item_id);
  const seen = (tag: string | null) =>
    withSystem(
      (tx) => tx`update workbook_sources set last_checked_at = now(), file_name = ${item.name},
                   web_url = ${item.webUrl}, last_content_tag = ${tag}
                 where workbook_id = ${source.workbook_id} and item_id = ${source.item_id}`,
    );
  if (!force && item.cTag && item.cTag === source.last_content_tag) {
    await seen(item.cTag);
    return { version: null, message: `${name} has not changed` };
  }
  const [uploaded] = await withSystem(
    (tx) => tx`select 1 from workbook_versions
               where workbook_id = ${source.workbook_id} and status = 'preview' and origin = 'upload'`,
  );
  if (!force && uploaded) {
    await seen(source.last_content_tag);
    return {
      version: null,
      message: `${name} was not compared, because an upload is waiting for confirmation`,
    };
  }
  const data = await downloadItem(key, source.drive_id, source.item_id);
  const parsed = await readWorkbook(source.kind, data);
  let version: string | null = null;
  try {
    version = await withSystem((tx) =>
      openPreview(
        tx,
        { kind: source.kind, name: item.name, data, parsed },
        { userId, origin: key },
      ),
    );
  } catch (cause) {
    // The same content as the active version: nothing to confirm.
    if ((cause as { code?: string }).code !== "P0001") throw cause;
  }
  await seen(item.cTag ?? null);
  return {
    version,
    message: version
      ? `${name} has a new version waiting for confirmation`
      : `${name} has not changed`,
  };
}

export async function workbookSources(key: DriveKey | null = null) {
  return withSystem(
    (tx) => tx<Source[]>`
      select s.workbook_id, w.kind, s.integration_key, s.drive_id, s.item_id, s.last_content_tag
      from workbook_sources s join master_workbooks w on w.id = s.workbook_id
      where ${key}::text is null or s.integration_key = ${key} order by w.kind`,
  );
}

async function syncDrive(key: DriveKey, until: number) {
  const notes: string[] = [];
  const problems: string[] = [];
  const copies = await sendCopies({ key, retry: true, until });
  if (copies.saved) notes.push(`${count(copies.saved, "file", "files")} saved`);
  if (copies.failed)
    problems.push(`${count(copies.failed, "file was", "files were")} not saved: ${copies.problem}`);
  for (const source of await workbookSources(key)) {
    try {
      notes.push((await checkWorkbook(source, null)).message);
    } catch (cause) {
      if (!(cause instanceof MicrosoftError || cause instanceof FileError)) throw cause;
      problems.push(`${WORKBOOK_NAMES[source.kind]}: ${cause.message}`);
    }
  }
  // With nothing to send or compare, this still proves that the sign-in works.
  if (!notes.length && !problems.length) await testDrive(key);
  if (problems.length) throw new Unfinished([...problems, ...notes].join(". "));
  return notes.length ? notes.join(". ") : "Nothing new";
}

/** The smallest request that needs a working sign-in and permission. */
export async function testDrive(key: DriveKey) {
  if (key === "onedrive") return myDrive();
  const [row] = await withSystem(
    (tx) => tx`select config -> 'site' ->> 'id' as site from integrations where key = 'sharepoint'`,
  );
  return row.site ? getSite(row.site) : accessToken(key, true);
}

async function syncForms() {
  const r = await pullResponses();
  const notes = [
    r.added || r.changed
      ? [
          r.added && count(r.added, "new response", "new responses"),
          r.changed && count(r.changed, "changed response", "changed responses"),
        ]
          .filter(Boolean)
          .join(" and ")
      : "No new responses",
  ];
  if (r.cut.length)
    throw new Unfinished(
      `${r.cut.join(", ")} has more than 10,000 rows, so not all were read. Archive old rows. ${notes[0]}`,
    );
  return notes[0];
}

/** Runs one service and writes the log entry, whatever happens. */
async function logged(
  key: SyncKey,
  daily: boolean,
  work: () => Promise<string>,
): Promise<SyncResult> {
  const run = await withSystem(async (tx) => {
    await tx`update sync_runs set status = 'failed', finished_at = now(), message = 'The run was cut off.'
             where integration_key = ${key} and status = 'running' and started_at < now() - interval '10 minutes'`;
    const [row] =
      await tx`insert into sync_runs (integration_key, status, daily) values (${key}, 'running', ${daily})
                           on conflict do nothing returning id`;
    return row?.id as string | undefined;
  });
  if (!run) return { key, ok: false, message: "A synchronization is already running." };
  let ok = true;
  let message: string;
  try {
    message = await work();
  } catch (cause) {
    ok = false;
    const known =
      cause instanceof MicrosoftError || cause instanceof FileError || cause instanceof Unfinished;
    if (!known) console.error(`synchronizing ${key} failed`, cause);
    message = known ? cause.message : "The synchronization failed. The server log has the details.";
  }
  message = message.replace(/\.*$/, ".");
  await withSystem(async (tx) => {
    await tx`update sync_runs set status = ${ok ? "succeeded" : "failed"}, message = ${message}, finished_at = now()
             where id = ${run}`;
    await tx`update integrations set last_error = ${ok ? null : message},
               last_success_at = case when ${ok} then now() else last_success_at end where key = ${key}`;
  });
  return { key, ok, message };
}

export async function synchronize(daily: boolean): Promise<SyncResult[]> {
  const until = Date.now() + 100_000;
  const rows = await withSystem(
    (tx) => tx`select key from integrations i where status in ('connected', 'error')
                 and exists (select 1 from integration_credentials c where c.integration_key = i.key)
                 and key in ('sharepoint', 'onedrive') order by key desc`,
  );
  const results: SyncResult[] = [];
  for (const { key } of rows)
    if (isDriveKey(key)) results.push(await logged(key, daily, () => syncDrive(key, until)));
  const [forms] = await withSystem(
    (tx) => tx`select 1 from forms_connections where active limit 1`,
  );
  if (forms && rows.some((r) => r.key === "sharepoint"))
    results.push(await logged("microsoft_forms", daily, syncForms));
  return results;
}

export const syncName = (key: string) =>
  isDriveKey(key) ? DRIVES[key].name : key === "microsoft_forms" ? "Microsoft Forms" : key;

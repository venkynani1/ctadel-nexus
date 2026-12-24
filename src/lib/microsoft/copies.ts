import "server-only";
import { after } from "next/server";
import { withSystem } from "../db";
import type { DriveKey } from "./app";
import { uploadFile } from "./graph";
import { MicrosoftError } from "./oauth";

export type Purpose = "documents" | "reports" | "workbooks";
export const PURPOSES: Record<Purpose, { name: string; text: string }> = {
  documents: { name: "Documents", text: "Trainer evaluations and training feedback reports" },
  reports: { name: "Training reports", text: "Monthly and annual Excel and PowerPoint reports" },
  workbooks: { name: "Master workbooks", text: "Workbooks uploaded and imported in this app" },
};

type Waiting = {
  id: string;
  purpose: Purpose;
  file_name: string;
  integration_key: DriveKey;
  drive_id: string;
  folder_id: string;
};

/**
 * Sends waiting files to their folder. A file is claimed first, so two runs never send it twice,
 * and a claim that is ten minutes old belongs to a run that was cut off.
 */
async function claim(key: DriveKey | null, retry: boolean) {
  return withSystem(async (tx) => {
    const [row] = await tx<Waiting[]>`
      update file_copies c set status = 'sending', claimed_at = now(), error = null
      from storage_locations l
      where l.purpose = c.purpose and c.id = (
        select f.id from file_copies f
        join storage_locations s on s.purpose = f.purpose
        join integrations i on i.key = s.integration_key and i.status = 'connected'
        where (${key}::text is null or s.integration_key = ${key})
          and (f.status = 'pending'
               or (f.status = 'sending' and f.claimed_at < now() - interval '10 minutes')
               or (${retry} and f.status = 'failed' and f.claimed_at < now() - interval '1 minute'))
        order by f.created_at limit 1 for update of f skip locked)
      returning c.id, c.purpose, l.integration_key, l.drive_id, l.folder_id,
        coalesce((select file_name from documents where id = c.document_id),
                 (select 'v' || version_no || ' ' || file_name from workbook_versions
                  where id = c.workbook_version_id)) as file_name`;
    return row as Waiting | undefined;
  });
}

export async function sendCopies({
  key = null as DriveKey | null,
  retry = false,
  until = Date.now() + 45_000,
} = {}) {
  const done = { saved: 0, failed: 0, problem: null as string | null };
  while (Date.now() < until) {
    const copy = await claim(key, retry);
    if (!copy) break;
    try {
      const [{ data }] = await withSystem(
        (tx) => tx`select s.data from file_copies c
          left join documents d on d.id = c.document_id
          left join workbook_versions v on v.id = c.workbook_version_id
          join stored_files s on s.path = coalesce(d.storage_path, v.storage_path)
          where c.id = ${copy.id}`,
      );
      const item = await uploadFile(
        copy.integration_key,
        { driveId: copy.drive_id, folderId: copy.folder_id },
        copy.file_name,
        Buffer.from(data),
        // A report made again is a newer version of the same file. Two documents are two files.
        copy.purpose === "reports" ? "replace" : "rename",
      );
      await withSystem(
        (
          tx,
        ) => tx`update file_copies set status = 'saved', saved_at = now(), web_url = ${item.webUrl}
                   where id = ${copy.id}`,
      );
      done.saved++;
    } catch (cause) {
      const known = cause instanceof MicrosoftError;
      if (!known) console.error("copying a file failed", cause);
      const message = known ? cause.message : "The file could not be copied.";
      await withSystem(
        (tx) =>
          tx`update file_copies set status = 'failed', error = ${message} where id = ${copy.id}`,
      );
      done.failed++;
      done.problem ??= message;
      // The next file would fail for the same reason.
      if (known && cause.signInAgain) break;
    }
  }
  return done;
}

/** Copies new files once the person has their answer. What fails is tried again by the next sync. */
export function sendCopiesLater() {
  try {
    after(() => sendCopies().catch((cause) => console.error("copying files failed", cause)));
  } catch {
    // Outside a web request there is no "after". The files wait for the next synchronization.
  }
}

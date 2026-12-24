import "server-only";
import type { Tx } from "./db";
import { sha256, storeFile } from "./documents/store";
import { FileError } from "./source-file";
import { WORKBOOK_NAMES, type ParsedWorkbook, type WorkbookKind } from "./workbook";
import { parseWorkbook, planImport, savePreview } from "./workbook-import";

export const refuse = (message: string) => Object.assign(new Error(message), { code: "P0001" });

/** One import at a time. Both workbooks share accounts and categories, so they share the lock. */
export async function lockWorkbook(tx: Tx, kind: WorkbookKind) {
  await tx`select pg_advisory_xact_lock(hashtext('nexus.workbook_import'))`;
  const [workbook] = await tx`select id from master_workbooks where kind = ${kind}`;
  return workbook.id as string;
}

export async function readWorkbook(kind: WorkbookKind, data: Buffer) {
  const parsed = await parseWorkbook(data);
  if (parsed.kind !== kind)
    throw new FileError(
      `This is the ${WORKBOOK_NAMES[parsed.kind]} workbook, not ${WORKBOOK_NAMES[kind]}. Choose it in the ${WORKBOOK_NAMES[parsed.kind]} box.`,
    );
  return parsed;
}

/** Stores the original file as a new version and compares it. Training records are not touched. */
export async function openPreview(
  tx: Tx,
  file: { kind: WorkbookKind; name: string; data: Buffer; parsed: ParsedWorkbook },
  source: { userId: string | null; origin: "upload" | "sharepoint" | "onedrive" },
) {
  const workbook = await lockWorkbook(tx, file.kind);
  const hash = sha256(file.data);
  const [active] = await tx`
    select 1 from workbook_versions where workbook_id = ${workbook} and is_active and sha256 = ${hash}`;
  if (active) throw refuse("This is the same file as the active version. Nothing to import");
  await tx`update import_runs set status = 'rolled_back', finished_at = now()
           where status = 'preview' and version_id in
             (select id from workbook_versions where workbook_id = ${workbook} and status = 'preview')`;
  await tx`update workbook_versions set status = 'rejected'
           where workbook_id = ${workbook} and status = 'preview'`;
  const path = await storeFile(tx, "master_workbook", file.name, file.data);
  const [version] = await tx`
    insert into workbook_versions (workbook_id, version_no, file_name, storage_path, sha256, size_bytes, status, uploaded_by, origin)
    select ${workbook}, coalesce(max(version_no), 0) + 1, ${file.name}, ${path}, ${hash}, ${file.data.length},
           'preview', ${source.userId}, ${source.origin}
    from workbook_versions where workbook_id = ${workbook} returning id`;
  await savePreview(tx, version.id, await planImport(tx, workbook, file.parsed));
  return version.id as string;
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { withUser, type Tx } from "@/lib/db";
import { sha256, storeFile } from "@/lib/documents/store";
import { databaseMessage } from "@/lib/form-error";
import { FileError } from "@/lib/source-file";
import { FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { applyImport, parseWorkbook, planImport, savePreview } from "@/lib/workbook-import";

const uuid = z.uuid();
const refuse = (message: string) => Object.assign(new Error(message), { code: "P0001" });

/** One import at a time. Both workbooks share accounts and categories, so they share the lock. */
async function lockWorkbook(tx: Tx, kind: WorkbookKind) {
  await tx`select pg_advisory_xact_lock(hashtext('nexus.workbook_import'))`;
  const [workbook] = await tx`select id from master_workbooks where kind = ${kind}`;
  return workbook.id as string;
}

/** Stores the original file as a new version and compares it. Training records are not touched. */
async function preview(userId: string, kind: WorkbookKind, name: string, data: Buffer) {
  const parsed = await parseWorkbook(data);
  if (parsed.kind !== kind)
    throw new FileError(
      `This is the ${WORKBOOK_NAMES[parsed.kind]} workbook. Upload it in the ${WORKBOOK_NAMES[parsed.kind]} box.`,
    );
  return withUser(userId, async (tx) => {
    const workbook = await lockWorkbook(tx, kind);
    const hash = sha256(data);
    const [active] = await tx`
      select 1 from workbook_versions where workbook_id = ${workbook} and is_active and sha256 = ${hash}`;
    if (active) throw refuse("This is the same file as the active version. Nothing to import");
    await tx`update import_runs set status = 'rolled_back', finished_at = now()
             where status = 'preview' and version_id in
               (select id from workbook_versions where workbook_id = ${workbook} and status = 'preview')`;
    await tx`update workbook_versions set status = 'rejected'
             where workbook_id = ${workbook} and status = 'preview'`;
    const path = await storeFile(tx, "master_workbook", name, data);
    const [version] = await tx`
      insert into workbook_versions (workbook_id, version_no, file_name, storage_path, sha256, size_bytes, status, uploaded_by)
      select ${workbook}, coalesce(max(version_no), 0) + 1, ${name}, ${path}, ${hash}, ${data.length}, 'preview', ${userId}
      from workbook_versions where workbook_id = ${workbook} returning id`;
    await savePreview(tx, version.id, await planImport(tx, workbook, parsed));
    return version.id as string;
  });
}

export async function uploadWorkbook(
  kind: WorkbookKind,
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  if (!(kind in WORKBOOK_NAMES)) return { error: "Choose the workbook again." };
  const file = data.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the Excel file first." };
  if (file.size > MAX_FILE_BYTES) return { error: FILE_TOO_LARGE };
  let id: string;
  try {
    const name = file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(-150);
    id = await preview(user.id, kind, name, Buffer.from(await file.arrayBuffer()));
  } catch (cause) {
    return { error: cause instanceof FileError ? cause.message : databaseMessage(cause) };
  }
  redirect(`/master-data/${id}`);
}

/** Restoring goes through the same preview, so nothing changes until it is confirmed. */
export async function restoreVersion(versionId: string): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  let id: string;
  try {
    const [old] = await withUser(
      user.id,
      (tx) => tx`select v.file_name, w.kind, f.data from workbook_versions v
                 join master_workbooks w on w.id = v.workbook_id
                 join stored_files f on f.path = v.storage_path where v.id = ${uuid.parse(versionId)}`,
    );
    if (!old) return { error: "This version is no longer available." };
    id = await preview(user.id, old.kind, old.file_name, Buffer.from(old.data));
  } catch (cause) {
    return { error: cause instanceof FileError ? cause.message : databaseMessage(cause) };
  }
  redirect(`/master-data/${id}`);
}

export async function confirmImport(versionId: string): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  const id = uuid.parse(versionId);
  try {
    await withUser(user.id, async (tx) => {
      const [{ kind } = { kind: null }] = await tx`
        select w.kind from workbook_versions v join master_workbooks w on w.id = v.workbook_id
        where v.id = ${id}`;
      if (!kind) throw refuse("This preview is no longer open. Upload the workbook again");
      const workbook = await lockWorkbook(tx, kind);
      const [version] = await tx`
        select r.id as run, r.summary ->> 'fingerprint' as fingerprint, f.data
        from workbook_versions v join import_runs r on r.version_id = v.id and r.status = 'preview'
        join stored_files f on f.path = v.storage_path
        where v.id = ${id} and v.workbook_id = ${workbook} and v.status = 'preview'`;
      if (!version) throw refuse("This preview is no longer open. Upload the workbook again");
      const plan = await planImport(tx, workbook, await parseWorkbook(Buffer.from(version.data)));
      if (plan.summary.fingerprint !== version.fingerprint)
        throw refuse("The records changed after this preview. Upload the workbook again");
      await applyImport(tx, workbook, id, plan.changes, kind);
      await tx`update import_runs set status = 'applied', confirmed_by = ${user.id}, finished_at = now()
               where id = ${version.run}`;
      await tx`select write_audit('workbook_imported', 'workbook_versions', ${id}, '{}')`;
    });
  } catch (cause) {
    const message = (() => {
      try {
        return databaseMessage(cause);
      } catch {
        console.error("import failed", cause);
        return "The import failed and nothing was changed.";
      }
    })();
    await withUser(
      user.id,
      (tx) => tx`update import_runs set error = ${message}
                 where version_id = ${id} and status = 'preview'`,
    );
    return { error: message };
  }
  revalidatePath("/", "layout");
  return { success: "Import finished." };
}

export async function rejectImport(versionId: string): Promise<FormState> {
  const user = await requirePermission("master_data", "manage");
  const id = uuid.parse(versionId);
  await withUser(user.id, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('nexus.workbook_import'))`;
    await tx`update workbook_versions set status = 'rejected' where id = ${id} and status = 'preview'`;
    await tx`update import_runs set status = 'rolled_back', finished_at = now()
             where version_id = ${id} and status = 'preview'`;
  });
  redirect("/master-data");
}

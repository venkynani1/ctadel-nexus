"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { saveAttendance } from "@/lib/attendance";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { databaseMessage } from "@/lib/form-error";
import { lockWorkbook, openPreview, readWorkbook, refuse } from "@/lib/import-preview";
import { sendCopiesLater } from "@/lib/microsoft/copies";
import { FileError } from "@/lib/source-file";
import { FILE_TOO_LARGE, MAX_FILE_BYTES, type FormState } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { applyImport, parseWorkbook, planImport } from "@/lib/workbook-import";

const uuid = z.uuid();
async function preview(
  userId: string,
  kind: WorkbookKind,
  name: string,
  data: Buffer,
  origin: "upload" | "sharepoint" | "onedrive" = "upload",
) {
  const parsed = await readWorkbook(kind, data);
  return withUser(userId, (tx) =>
    openPreview(tx, { kind, name, data, parsed }, { userId, origin }),
  );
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
      const parsed = await parseWorkbook(Buffer.from(version.data));
      const plan = await planImport(tx, workbook, parsed);
      if (plan.summary.fingerprint !== version.fingerprint)
        throw refuse("The records changed after this preview. Upload the workbook again");
      await tx`select set_config('nexus.importing', 'on', true)`;
      await applyImport(tx, workbook, id, plan.changes, kind);
      if (parsed.kind === "ctadel_metrics") await saveAttendance(tx, id, parsed.attendance ?? []);
      await tx`update import_runs set status = 'applied', confirmed_by = ${user.id}, finished_at = now()
               where id = ${version.run}`;
      const { new: added, modified, possible_deletion: missing } = plan.summary;
      await tx`select write_audit('workbook_imported', 'workbook_versions', ${id},
                 ${tx.json({ new: added, changed: modified, missing })})`;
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
  sendCopiesLater();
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
